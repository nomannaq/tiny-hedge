import { WebSocketGateway, WebSocketServer, SubscribeMessage, OnGatewayInit } from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';
import { Logger } from '@nestjs/common';
import { CandleAggregationService } from './candle-aggregator.service';
import { BinanceService } from './binance.service';
import { LiquidationLevelsService } from './liquidation-levels.service';
import { CascadeDetectionService } from './cascade-detection.service';
import { Timeframe } from './types';
import { PredictionSignalService } from './prediction-signal.service';

@WebSocketGateway()
export class MarketGateway implements OnGatewayInit {
    @WebSocketServer() server: Server;
    private logger = new Logger('MarketGateway');

    constructor(
        private readonly binanceService: BinanceService,
        private readonly candleService: CandleAggregationService,
        private readonly liquidationLevelsService: LiquidationLevelsService,
        private readonly cascadeDetectionService: CascadeDetectionService,
        private readonly predictionSignalService: PredictionSignalService,
    ) { }

    afterInit() {
        // Forward aggregated candle updates
        this.candleService.candleUpdate$.subscribe(({ symbol, timeframe, candle }) => {
            this.broadcast('candle', { symbol, timeframe, data: candle });
        });

        // Forward raw trades
        this.binanceService.trade$.subscribe((trade) => {
            this.broadcast('trade', { data: trade });
        });

        // Forward liquidations AND process for cascade detection
        this.binanceService.liquidation$.subscribe((liq) => {
            this.broadcast('liquidation', { data: liq });

            // Process for cascade detection
            this.cascadeDetectionService.processLiquidation(liq);
        });

        // Forward liquidation levels
        this.liquidationLevelsService.liquidationLevels$.subscribe((levels) => {
            this.broadcast('liquidationLevels', { data: levels });
        });

        // Forward cascade events
        this.cascadeDetectionService.cascadeEvent$.subscribe((cascade) => {
            this.broadcast('cascadeEvent', { data: cascade });
        });

        // Forward trade signals (reversals)
        this.cascadeDetectionService.tradeSignal$.subscribe((signal) => {
            this.broadcast('tradeSignal', { data: signal });
        });

        // Forward prediction signals (generated every minute)
        // Forward prediction signals (generated every minute)
        const sendSignal = () => {
            const signal = this.predictionSignalService.generateSignal('BTCUSDT', '1m');
            this.broadcast('predictionSignal', { data: signal });
        };

        // Send immediately on startup
        setTimeout(sendSignal, 5000); // Wait 5s for services to initialize

        setInterval(sendSignal, 60 * 1000);

    }

    handleConnection(client: WebSocket) {
        this.logger.log('Client connected');
        // Send latest signal to new client immediately
        const signal = this.predictionSignalService.generateSignal('BTCUSDT', '1m');
        client.send(JSON.stringify({ event: 'predictionSignal', data: signal }));
    }

    handleDisconnect(client: WebSocket) {
        this.logger.log('Client disconnected');
    }

    @SubscribeMessage('subscribe')
    handleSubscribe(client: WebSocket, payload: { timeframe: Timeframe }) {
        // Optional: client could subscribe to specific TFs to save bandwidth.
        // For now, we broadcast everything to everyone (simple monolith).
    }

    private broadcast(event: string, payload: any) {
        const message = JSON.stringify({ event, ...payload });
        this.server.clients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        });
    }
}
