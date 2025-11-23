// OI Analyzer Service
// src/market/oi-analyzer.service.ts
import { lastValueFrom, of } from 'rxjs';
import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { map, catchError } from 'rxjs/operators';

export interface OIDataPoint {
    time: number; // Unix seconds
    openInterest: number;
    price: number;
}

export interface OIDivergence {
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    confidence: number; // 0-100
}

/**
 * Service to fetch and analyze Open Interest (OI) data from Binance.
 * It provides utilities to calculate OI change rates, detect price/OI divergence,
 * and generate a simple price direction prediction based on OI patterns.
 */
@Injectable()
export class OIAnalyzerService {
    private readonly logger = new Logger(OIAnalyzerService.name);
    private readonly binanceOiEndpoint = 'https://fapi.binance.com/futures/data/openInterestHist';

    // In‑memory cache of recent OI points (max 500 points)
    private oiCache: OIDataPoint[] = [];

    constructor(private readonly httpService: HttpService) { }

    /**
     * Fetch OI history for a symbol.
     * Binance returns data in the form:
     * [{ "symbol": "BTCUSDT", "sumOpenInterest": "12345", "timestamp": 1620000000 }]
     */
    async fetchOI(symbol: string, period: '1m' | '5m' = '1m'): Promise<OIDataPoint[]> {
        try {
            const response = await lastValueFrom(
                this.httpService
                    .get<any>(this.binanceOiEndpoint, {
                        params: { symbol: symbol.toUpperCase(), period },
                    })
                    .pipe(
                        map((res) => res.data as any[]),
                        map((data) =>
                            data.map((d) => ({
                                time: Math.floor(d.timestamp / 1000),
                                openInterest: parseFloat(d.sumOpenInterest),
                                price: 0,
                            })),
                        ),
                        catchError((err) => {
                            this.logger.error(`Failed to fetch OI for ${symbol}: ${err.message} `);
                            return of([] as OIDataPoint[]);
                        }),
                    ),
            );

            // Keep cache size limited
            this.oiCache = [...this.oiCache, ...response].slice(-500);
            return response;
        } catch (e) {
            this.logger.error(`Exception fetching OI for ${symbol}: ${e} `);
            return [];
        }
    }

    /**
     * Calculate OI change percentage over the last N minutes.
     */
    calculateOIChange(minutes: number = 5): number {
        if (this.oiCache.length < 2) return 0;
        const now = this.oiCache[this.oiCache.length - 1];
        const pastIdx = this.oiCache.findIndex((p) => now.time - p.time >= minutes * 60);
        if (pastIdx === -1) return 0;
        const past = this.oiCache[pastIdx];
        const change = ((now.openInterest - past.openInterest) / past.openInterest) * 100;
        return Number(change.toFixed(2));
    }

    /**
     * Detect divergence between price movement and OI.
     * Simple heuristic: if price moves up but OI falls => bearish divergence, etc.
     */
    detectDivergence(priceChange: number, oiChange: number): OIDivergence {
        const tolerance = 0.5; // % tolerance for "no divergence"
        if (Math.abs(priceChange) < tolerance && Math.abs(oiChange) < tolerance) {
            return { direction: 'NEUTRAL', confidence: 50 };
        }
        if (priceChange > 0 && oiChange < 0) {
            // Price up, OI down -> bearish signal
            return { direction: 'BEARISH', confidence: Math.min(100, Math.abs(oiChange) * 2) };
        }
        if (priceChange < 0 && oiChange > 0) {
            // Price down, OI up -> bullish signal
            return { direction: 'BULLISH', confidence: Math.min(100, Math.abs(oiChange) * 2) };
        }
        return { direction: 'NEUTRAL', confidence: 50 };
    }

    /**
     * Predict price direction based on OI trends.
     * Returns a simple score: positive = bullish, negative = bearish.
     */
    predictDirection(): number {
        const oiChange = this.calculateOIChange(5);
        // Simple rule: strong OI increase -> bullish pressure
        if (oiChange > 10) return 1; // bullish
        if (oiChange < -10) return -1; // bearish
        return 0; // neutral
    }
}
