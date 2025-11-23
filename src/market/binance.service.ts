import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import WebSocket from 'ws';
import { Subject } from 'rxjs';
import { BinanceKline, BinanceTrade, Liquidation } from './types';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Liquidation as LiquidationEntity } from '../database/entities/liquidation.entity';

@Injectable()
export class BinanceService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(BinanceService.name);
    private ws: WebSocket | null = null;
    private readonly baseUrl = 'wss://fstream.binance.com/ws';
    private isDestroyed = false;
    private readonly symbols = ['btcusdt', 'ethusdt'];

    public readonly kline$ = new Subject<BinanceKline>();
    public readonly trade$ = new Subject<BinanceTrade>();
    public readonly liquidation$ = new Subject<Liquidation>();

    constructor(
        @InjectRepository(LiquidationEntity)
        private readonly liquidationRepo: Repository<LiquidationEntity>,
    ) { }

    onModuleInit() {
        // Do nothing, wait for CandleAggregationService to trigger start
    }

    async start() {
        await this.fetchHistory();
        this.connect();
    }

    private async fetchHistory() {
        const symbols = ['BTCUSDT', 'ETHUSDT'];

        for (const symbol of symbols) {
            const endpoints = [
                `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1m&limit=1000`,
                `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1m&limit=1000`
            ];

            let loaded = false;
            for (const endpoint of endpoints) {
                try {
                    this.logger.log(`Fetching historical data for ${symbol} from ${endpoint}...`);
                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 5000);

                    const response = await fetch(endpoint, { signal: controller.signal });
                    clearTimeout(timeoutId);

                    if (!response.ok) throw new Error(`HTTP ${response.status}`);

                    const data = await response.json();

                    if (Array.isArray(data) && data.length > 0) {
                        this.logger.log(`Loaded ${data.length} historical candles for ${symbol}`);

                        data.forEach((k: any) => {
                            const kline: BinanceKline = {
                                t: k[0],
                                T: k[6],
                                s: symbol,
                                i: '1m',
                                f: 0,
                                L: 0,
                                o: k[1],
                                c: k[4],
                                h: k[2],
                                l: k[3],
                                v: k[5],
                                n: k[8],
                                x: true,
                                q: k[7],
                                V: k[9],
                                Q: k[10],
                                B: '0'
                            };
                            this.kline$.next(kline);
                        });
                        loaded = true;
                        break; // Success for this symbol
                    }
                } catch (err) {
                    this.logger.warn(`Failed to fetch from ${endpoint}: ${err.message}`);
                }
            }
            if (!loaded) {
                this.logger.error(`Could not fetch historical data for ${symbol} from any source.`);
            }
        }
    }

    private connect() {
        if (this.isDestroyed) return;

        const streams = this.symbols.flatMap(s => [`${s}@kline_1m`, `${s}@trade`, `${s}@forceOrder`]);
        const url = `${this.baseUrl}/${streams.join('/')}`;

        this.logger.log(`Connecting to Binance WebSocket: ${url}`);
        this.ws = new WebSocket(url);

        this.ws.on('open', () => {
            this.logger.log('Connected to Binance WebSocket');
        });

        this.ws.on('message', (data: WebSocket.Data) => {
            try {
                const msg = JSON.parse(data.toString());
                if (msg.e === 'kline') {
                    this.kline$.next(msg.k);
                } else if (msg.e === 'aggTrade' || msg.e === 'trade') {
                    this.trade$.next(msg);
                } else if (msg.e === 'forceOrder') {
                    const liq = msg.o;
                    const liquidation: Liquidation = {
                        time: liq.T,
                        symbol: liq.s,
                        side: liq.S === 'SELL' ? 'Long' : 'Short',
                        price: parseFloat(liq.p),
                        amount: parseFloat(liq.q) * parseFloat(liq.p),
                    };
                    this.liquidation$.next(liquidation);
                    this.saveLiquidation(liquidation);
                }
            } catch (err) {
                this.logger.error('Error parsing message', err);
            }
        });

        this.ws.on('close', () => {
            this.logger.warn('Binance WebSocket closed, reconnecting in 5s...');
            this.ws = null;
            if (!this.isDestroyed) {
                setTimeout(() => this.connect(), 5000);
            }
        });

        this.ws.on('error', (err) => {
            this.logger.error('Binance WebSocket error', err);
            if (this.ws) {
                this.ws.close();
            }
        });
    }

    private async saveLiquidation(liq: Liquidation) {
        try {
            await this.liquidationRepo.save({
                symbol: liq.symbol,
                time: liq.time,
                side: liq.side,
                price: liq.price,
                amount: liq.amount,
            });
        } catch (err) {
            this.logger.error(`Failed to save liquidation for ${liq.symbol}`, err);
        }
    }

    onModuleDestroy() {
        this.isDestroyed = true;
        if (this.ws) {
            this.ws.close();
        }
    }
}
