import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import WebSocket from 'ws';
import { BinanceService } from './binance.service';

export interface LiquidationLevel {
    price: number;
    side: 'long' | 'short';
    leverage: number;
    volume: number; // Estimated volume that would be liquidated
    intensity: number; // 0-1 for visual intensity
}

export interface LiquidationLevels {
    symbol: string;
    currentPrice: number;
    levels: LiquidationLevel[];
    timestamp: number;
}

@Injectable()
export class LiquidationLevelsService implements OnModuleInit {
    private readonly logger = new Logger(LiquidationLevelsService.name);
    private depthWs: WebSocket | null = null;
    private symbols = ['btcusdt', 'ethusdt'];

    // Store orderbook data
    private orderbooks: Map<string, { bids: [string, string][], asks: [string, string][] }> = new Map();

    // Store open interest data
    private openInterest: Map<string, number> = new Map();

    // Store trade clusters (Price -> { netVolume, totalVolume, timestamp })
    private tradeClusters: Map<string, Map<number, { netVolume: number, totalVolume: number, timestamp: number }>> = new Map();

    public readonly liquidationLevels$ = new Subject<LiquidationLevels>();

    constructor(private readonly binanceService: BinanceService) { }

    onModuleInit() {
        this.connectDepthStream();
        this.startOpenInterestPolling();
        this.subscribeToTrades();

        // Decay clusters every second
        setInterval(() => this.decayClusters(), 1000);
    }

    private connectDepthStream() {
        // Subscribe to orderbook depth for both symbols
        const streams = this.symbols.map(s => `${s}@depth20@100ms`);
        const url = `wss://fstream.binance.com/stream?streams=${streams.join('/')}`;

        this.logger.log(`Connecting to depth stream: ${url}`);
        this.depthWs = new WebSocket(url);

        this.depthWs.on('open', () => {
            this.logger.log('Connected to depth stream');
        });

        this.depthWs.on('message', (data: WebSocket.Data) => {
            try {
                const msg = JSON.parse(data.toString());
                if (msg.data) {
                    const symbol = msg.stream.split('@')[0].toUpperCase();
                    this.orderbooks.set(symbol, {
                        bids: msg.data.b,
                        asks: msg.data.a
                    });

                    // Calculate and emit liquidation levels
                    this.calculateLiquidationLevels(symbol);
                }
            } catch (err) {
                this.logger.error('Error parsing depth message', err);
            }
        });

        this.depthWs.on('close', () => {
            this.logger.warn('Depth stream closed, reconnecting...');
            setTimeout(() => this.connectDepthStream(), 5000);
        });
    }

    private async startOpenInterestPolling() {
        // Poll open interest every 30 seconds
        const pollOpenInterest = async () => {
            for (const symbol of this.symbols) {
                try {
                    const response = await fetch(
                        `https://fapi.binance.com/fapi/v1/openInterest?symbol=${symbol.toUpperCase()}`
                    );
                    const data = await response.json();
                    if (data.openInterest) {
                        this.openInterest.set(symbol.toUpperCase(), parseFloat(data.openInterest));
                    }
                } catch (err) {
                    this.logger.error(`Failed to fetch open interest for ${symbol}`, err);
                }
            }
        };

        await pollOpenInterest();
        setInterval(pollOpenInterest, 30000);
        await pollOpenInterest();
        setInterval(pollOpenInterest, 30000);
    }

    private subscribeToTrades() {
        this.binanceService.trade$.subscribe(trade => {
            if (trade.e !== 'aggTrade') return; // Only use aggTrades for volume

            const symbol = trade.s.toUpperCase();
            const price = parseFloat(trade.p);
            const quantity = parseFloat(trade.q);
            const isBuyerMaker = trade.m; // true = Sell (Short/Exit Long), false = Buy (Long/Exit Short)

            // If buyer is maker, it's a SELL order (taker sold into bid)
            // If buyer is NOT maker, it's a BUY order (taker bought from ask)
            const side = isBuyerMaker ? 'sell' : 'buy';
            const volume = price * quantity;

            if (!this.tradeClusters.has(symbol)) {
                this.tradeClusters.set(symbol, new Map());
            }

            const clusters = this.tradeClusters.get(symbol)!;

            // Bucket size: $10 for BTC, $1 for ETH
            const bucketSize = symbol.includes('BTC') ? 10 : 1;
            const bucket = Math.round(price / bucketSize) * bucketSize;

            const existing = clusters.get(bucket);
            if (existing) {
                existing.totalVolume += volume;
                existing.netVolume += side === 'buy' ? volume : -volume;
                existing.timestamp = Date.now();
            } else {
                clusters.set(bucket, {
                    totalVolume: volume,
                    netVolume: side === 'buy' ? volume : -volume,
                    timestamp: Date.now()
                });
            }
        });
    }

    private decayClusters() {
        const now = Date.now();
        this.tradeClusters.forEach((clusters, symbol) => {
            let changed = false;
            clusters.forEach((data, price) => {
                // Decay by 5% per second (faster decay for flow)
                data.totalVolume *= 0.95;
                data.netVolume *= 0.95;

                // Remove insignificant clusters
                if (data.totalVolume < 10000 || now - data.timestamp > 60000) { // 1 min lifetime
                    clusters.delete(price);
                    changed = true;
                }
            });
        });
    }

    private calculateLiquidationLevels(symbol: string) {
        const orderbook = this.orderbooks.get(symbol);
        if (!orderbook || orderbook.bids.length === 0 || orderbook.asks.length === 0) {
            return;
        }

        // Get current price (mid-price)
        const bestBid = parseFloat(orderbook.bids[0][0]);
        const bestAsk = parseFloat(orderbook.asks[0][0]);
        const currentPrice = (bestBid + bestAsk) / 2;

        const levels: LiquidationLevel[] = [];
        const leverages = [10, 25, 50, 100, 125];

        // Calculate liquidation prices for each leverage level
        for (const leverage of leverages) {
            // Long liquidation price (below current price)
            const longLiqPrice = currentPrice * (1 - 0.9 / leverage); // 90% maintenance margin
            const longVolume = this.estimateVolumeAtPrice(orderbook, longLiqPrice, 'bid');

            levels.push({
                price: longLiqPrice,
                side: 'long',
                leverage,
                volume: longVolume,
                intensity: this.calculateIntensity(longVolume, leverage)
            });

            // Short liquidation price (above current price)
            const shortLiqPrice = currentPrice * (1 + 0.9 / leverage);
            const shortVolume = this.estimateVolumeAtPrice(orderbook, shortLiqPrice, 'ask');

            levels.push({
                price: shortLiqPrice,
                side: 'short',
                leverage,
                volume: shortVolume,
                intensity: this.calculateIntensity(shortVolume, leverage)
            });
        }

        // Add orderbook cluster analysis
        const clusters = this.findOrderbookClusters(orderbook, currentPrice);
        levels.push(...clusters);

        // Add granular levels from Trade Flow (HVNs)
        const flowLevels = this.calculateLevelsFromClusters(symbol, currentPrice);
        levels.push(...flowLevels);

        // Emit the calculated levels
        this.liquidationLevels$.next({
            symbol,
            currentPrice,
            levels,
            timestamp: Date.now()
        });
    }

    private estimateVolumeAtPrice(
        orderbook: { bids: [string, string][], asks: [string, string][] },
        targetPrice: number,
        side: 'bid' | 'ask'
    ): number {
        const orders = side === 'bid' ? orderbook.bids : orderbook.asks;
        let volume = 0;

        for (const [price, qty] of orders) {
            const p = parseFloat(price);
            const q = parseFloat(qty);

            if (side === 'bid' && p >= targetPrice) {
                volume += q * p;
            } else if (side === 'ask' && p <= targetPrice) {
                volume += q * p;
            }
        }

        return volume;
    }

    private calculateIntensity(volume: number, leverage: number): number {
        // Higher leverage = more intensity
        // More volume = more intensity
        const leverageWeight = leverage / 125; // Normalize to 0-1
        const volumeWeight = Math.min(volume / 1000000, 1); // Cap at 1M

        return (leverageWeight * 0.6 + volumeWeight * 0.4);
    }

    private findOrderbookClusters(
        orderbook: { bids: [string, string][], asks: [string, string][] },
        currentPrice: number
    ): LiquidationLevel[] {
        const clusters: LiquidationLevel[] = [];
        const threshold = currentPrice * 0.001; // 0.1% price range for clustering

        // Find bid clusters (potential long liquidations)
        const bidClusters = this.clusterOrders(orderbook.bids, threshold, 'bid');
        for (const cluster of bidClusters) {
            if (cluster.volume > 100000) { // Only significant clusters
                clusters.push({
                    price: cluster.price,
                    side: 'long',
                    leverage: 0, // Cluster-based, not leverage-based
                    volume: cluster.volume,
                    intensity: Math.min(cluster.volume / 500000, 1)
                });
            }
        }

        // Find ask clusters (potential short liquidations)
        const askClusters = this.clusterOrders(orderbook.asks, threshold, 'ask');
        for (const cluster of askClusters) {
            if (cluster.volume > 100000) {
                clusters.push({
                    price: cluster.price,
                    side: 'short',
                    leverage: 0,
                    volume: cluster.volume,
                    intensity: Math.min(cluster.volume / 500000, 1)
                });
            }
        }

        return clusters;
    }

    private clusterOrders(
        orders: [string, string][],
        threshold: number,
        side: 'bid' | 'ask'
    ): { price: number, volume: number }[] {
        const clusters: { price: number, volume: number }[] = [];
        let currentCluster: { price: number, volume: number } | null = null;

        for (const [price, qty] of orders) {
            const p = parseFloat(price);
            const v = parseFloat(qty) * p;

            if (!currentCluster) {
                currentCluster = { price: p, volume: v };
            } else if (Math.abs(p - currentCluster.price) <= threshold) {
                // Add to current cluster
                currentCluster.volume += v;
                currentCluster.price = (currentCluster.price + p) / 2; // Average price
            } else {
                // Start new cluster
                if (currentCluster.volume > 0) {
                    clusters.push(currentCluster);
                }
                currentCluster = { price: p, volume: v };
            }
        }

        if (currentCluster && currentCluster.volume > 0) {
            clusters.push(currentCluster);
        }

        return clusters.sort((a, b) => b.volume - a.volume).slice(0, 5); // Top 5 clusters
    }
    private calculateLevelsFromClusters(symbol: string, currentPrice: number): LiquidationLevel[] {
        const clusters = this.tradeClusters.get(symbol);
        if (!clusters) return [];

        const levels: LiquidationLevel[] = [];
        const leverages = [25, 50, 100]; // Focus on high leverage for flow

        clusters.forEach((data, entryPrice) => {
            // Only process significant net flow
            if (Math.abs(data.netVolume) < 10000) return;

            const isNetLong = data.netVolume > 0;
            const side = isNetLong ? 'long' : 'short';

            // If Net Longs entered at entryPrice, they liquidate BELOW
            // If Net Shorts entered at entryPrice, they liquidate ABOVE

            leverages.forEach(leverage => {
                let liqPrice = 0;
                if (isNetLong) {
                    liqPrice = entryPrice * (1 - 0.9 / leverage);
                    // Only valid if liquidation price is reachable (e.g. below current for longs)
                    // But we show all potential levels
                } else {
                    liqPrice = entryPrice * (1 + 0.9 / leverage);
                }

                // Calculate intensity based on volume and recency
                const intensity = Math.min(Math.abs(data.netVolume) / 500000, 1);

                levels.push({
                    price: liqPrice,
                    side: side,
                    leverage: leverage,
                    volume: Math.abs(data.netVolume), // Use net volume as proxy for risk
                    intensity: intensity * 0.8 // Slightly lower intensity than orderbook
                });
            });
        });

        return levels;
    }
}
