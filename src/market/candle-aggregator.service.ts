import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { BinanceService } from './binance.service';
import { RingBuffer } from '../common/ring-buffer';
import { Candle, Timeframe, BinanceKline } from './types';
import { Subject } from 'rxjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Candle as CandleEntity } from '../database/entities/candle.entity';

@Injectable()
export class CandleAggregationService implements OnModuleInit {
    private readonly logger = new Logger(CandleAggregationService.name);

    // Symbol -> Timeframe -> RingBuffer
    private readonly buffers: Record<string, Record<Timeframe, RingBuffer<Candle>>> = {};

    // Symbol -> Timeframe -> Current Candle
    private currentCandles: Record<string, Record<Timeframe, Candle | null>> = {};

    // Symbol -> Timeframe -> Base Volume
    private baseVolume: Record<string, Record<Timeframe, number>> = {};

    public readonly candleUpdate$ = new Subject<{ symbol: string; timeframe: Timeframe; candle: Candle }>();

    constructor(
        private readonly binanceService: BinanceService,
        @InjectRepository(CandleEntity)
        private readonly candleRepo: Repository<CandleEntity>,
    ) { }

    async onModuleInit() {
        this.binanceService.kline$.subscribe((kline) => {
            this.processKline(kline);
        });

        // Start BinanceService after subscription is set up
        await this.binanceService.start();
    }

    private processKline(k: BinanceKline) {
        const symbol = k.s.toLowerCase();
        this.ensureInitialized(symbol);

        const candle: Candle = {
            time: k.t / 1000,
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c),
            volume: parseFloat(k.v),
        };

        // 1. Update 1m
        this.currentCandles[symbol]['1m'] = candle;
        this.emitUpdate(symbol, '1m', candle);

        if (k.x) {
            this.buffers[symbol]['1m'].push(candle);
            this.saveCandle(symbol, candle); // Persist to DB
        }

        // 2. Update Higher Timeframes
        this.updateHigherTimeframe(symbol, '5m', candle, k.x);
        this.updateHigherTimeframe(symbol, '15m', candle, k.x);
        this.updateHigherTimeframe(symbol, '1h', candle, k.x);
    }

    private ensureInitialized(symbol: string) {
        if (!this.buffers[symbol]) {
            this.buffers[symbol] = {
                '1m': new RingBuffer<Candle>(1000),
                '5m': new RingBuffer<Candle>(1000),
                '15m': new RingBuffer<Candle>(1000),
                '1h': new RingBuffer<Candle>(1000),
            };
            this.currentCandles[symbol] = {
                '1m': null, '5m': null, '15m': null, '1h': null
            };
            this.baseVolume[symbol] = {
                '1m': 0, '5m': 0, '15m': 0, '1h': 0
            };
        }
    }

    private updateHigherTimeframe(symbol: string, tf: Timeframe, klineCandle: Candle, isKlineClosed: boolean) {
        const durationMs = this.getDurationMs(tf);
        const klineTimeMs = klineCandle.time * 1000;
        const startTime = Math.floor(klineTimeMs / durationMs) * durationMs;

        if (!this.currentCandles[symbol][tf] || this.currentCandles[symbol][tf]!.time * 1000 !== startTime) {
            this.currentCandles[symbol][tf] = {
                time: startTime / 1000,
                open: klineCandle.open,
                high: klineCandle.high,
                low: klineCandle.low,
                close: klineCandle.close,
                volume: klineCandle.volume,
            };
            this.baseVolume[symbol][tf] = 0;
        } else {
            const c = this.currentCandles[symbol][tf]!;
            c.high = Math.max(c.high, klineCandle.high);
            c.low = Math.min(c.low, klineCandle.low);
            c.close = klineCandle.close;
            c.volume = this.baseVolume[symbol][tf] + klineCandle.volume;
        }

        this.emitUpdate(symbol, tf, this.currentCandles[symbol][tf]!);

        if (isKlineClosed && (klineTimeMs + 60000) % durationMs === 0) {
            this.buffers[symbol][tf].push({ ...this.currentCandles[symbol][tf]! });
        } else if (isKlineClosed) {
            this.baseVolume[symbol][tf] += klineCandle.volume;
        }
    }

    private getDurationMs(tf: Timeframe): number {
        switch (tf) {
            case '1m': return 60 * 1000;
            case '5m': return 5 * 60 * 1000;
            case '15m': return 15 * 60 * 1000;
            case '1h': return 60 * 60 * 1000;
        }
    }

    private emitUpdate(symbol: string, tf: Timeframe, candle: Candle) {
        this.candleUpdate$.next({ symbol, timeframe: tf, candle });
    }

    public getHistory(symbol: string, tf: Timeframe): Candle[] {
        const s = symbol.toLowerCase();
        this.ensureInitialized(s);
        const history = this.buffers[s][tf].toArray();
        if (this.currentCandles[s][tf]) {
            return [...history, this.currentCandles[s][tf]!];
        }
        return history;
    }

    private async saveCandle(symbol: string, candle: Candle) {
        try {
            await this.candleRepo.save({
                symbol: symbol,
                time: candle.time,
                open: candle.open,
                high: candle.high,
                low: candle.low,
                close: candle.close,
                volume: candle.volume,
            });
        } catch (err) {
            this.logger.error(`Failed to save candle for ${symbol}`, err);
        }
    }
}
