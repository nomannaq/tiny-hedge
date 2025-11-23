// src/market/prediction-signal.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { OIAnalyzerService } from './oi-analyzer.service';
import { MarketMakerDetectorService } from './market-maker-detector.service';
import { SpoofingDetectorService } from './spoofing-detector.service';
import { LiquidationPredictorService } from './liquidation-predictor.service';

export interface PredictionSignal {
    timestamp: number;
    symbol: string;
    direction: 'LONG' | 'SHORT' | 'NEUTRAL';
    confidence: number; // 0-100
    timeframe: '1m' | '5m' | '15m' | '1h';
    factors: {
        marketMakerActivity: number; // -100 to 100
        spoofingScore: number; // 0-100
        oiDivergence: number; // -100 to 100
        liquidationRisk: number; // 0-100
        orderFlowImbalance: number; // -100 to 100
    };
    entry: number;
    stopLoss: number;
    targets: number[];
    reasoning: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
}

/**
 * Service that aggregates data from various analyzers and produces a PredictionSignal.
 * The weighting scheme is simplistic and can be tuned later.
 */
@Injectable()
export class PredictionSignalService {
    private readonly logger = new Logger(PredictionSignalService.name);

    constructor(
        private readonly oiAnalyzer: OIAnalyzerService,
        private readonly marketMaker: MarketMakerDetectorService,
        private readonly spoofing: SpoofingDetectorService,
        private readonly liquidationPredictor: LiquidationPredictorService,
    ) { }

    /**
     * Generate a prediction signal for a given symbol and timeframe.
     */
    generateSignal(symbol: string, timeframe: '1m' | '5m' | '15m' | '1h'): PredictionSignal {
        const now = Date.now();
        // OI analysis
        const oiChange = this.oiAnalyzer.calculateOIChange(5);
        const priceChange = 0; // placeholder – in a full system we'd get recent price delta
        const oiDiv = this.oiAnalyzer.detectDivergence(priceChange, oiChange);

        // Market maker activity – placeholder values
        const marketMakerActivity = 0; // could be derived from MarketMakerDetectorService
        const spoofingScore = 0; // placeholder
        const liquidationRisk = this.liquidationPredictor.estimateCascadeProbability(symbol);
        const orderFlowImbalance = 0; // placeholder

        // Simple weighted confidence calculation
        const confidence =
            Math.max(0, oiDiv.confidence) * 0.4 +
            (100 - spoofingScore) * 0.2 +
            liquidationRisk * 0.3 +
            Math.abs(marketMakerActivity) * 0.1;

        const direction = oiDiv.direction === 'BULLISH' ? 'LONG' : oiDiv.direction === 'BEARISH' ? 'SHORT' : 'NEUTRAL';

        // Entry/stop/targets – naive example using OI direction
        const entry = 0; // to be filled with price from market data
        const stopLoss = 0;
        const targets = [];

        const riskLevel = confidence > 70 ? 'HIGH' : confidence > 40 ? 'MEDIUM' : 'LOW';

        const reasoning = `OI divergence ${oiDiv.direction} (confidence ${oiDiv.confidence}), spoofing score ${spoofingScore}, liquidation risk ${liquidationRisk}`;

        return {
            timestamp: now,
            symbol,
            direction,
            confidence: Math.min(100, Math.round(confidence)),
            timeframe,
            factors: {
                marketMakerActivity,
                spoofingScore,
                oiDivergence: oiDiv.confidence * (oiDiv.direction === 'BULLISH' ? 1 : -1),
                liquidationRisk,
                orderFlowImbalance,
            },
            entry,
            stopLoss,
            targets,
            reasoning,
            riskLevel,
        };
    }
}
