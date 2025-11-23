export interface Candle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface Liquidation {
    time: number;
    symbol: string;
    side: 'Long' | 'Short';
    price: number;
    amount: number;
}

export type Timeframe = '1m' | '5m' | '15m' | '1h';

export interface CandleUpdate {
    symbol: string;
    timeframe: string;
    candle: {
        time: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
    };
}

export interface LiquidationLevel {
    price: number;
    side: 'long' | 'short';
    leverage: number;
    volume: number;
    intensity: number;
}

export interface LiquidationLevels {
    symbol: string;
    currentPrice: number;
    levels: LiquidationLevel[];
    timestamp: number;
}

export interface CascadeEvent {
    id: string;
    timestamp: number;
    symbol: string;
    state: string;
    velocity: number;
    baselineVelocity: number;
    velocityMultiplier: number;
    totalVolume: number;
    duration: number;
    score: number;
    signal?: TradeSignal;
}

export interface TradeSignal {
    id: string;
    timestamp: number;
    symbol: string;
    side: string;
    confidence: string;
    entry: number;
    stopLoss: number;
    target1: number;
    target2: number;
    target3: number;
    cascadeScore: number;
    velocityMultiplier: number;
    reason: string;
}

export interface PredictionSignal {
    timestamp: number;
    symbol: string;
    direction: 'LONG' | 'SHORT' | 'NEUTRAL';
    confidence: number;
    timeframe: '1m' | '5m' | '15m' | '1h';
    factors: {
        marketMakerActivity: number;
        spoofingScore: number;
        oiDivergence: number;
        liquidationRisk: number;
        orderFlowImbalance: number;
    };
    entry: number;
    stopLoss: number;
    targets: number[];
    reasoning: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
}

type CandleCallback = (update: CandleUpdate) => void;
type LiquidationCallback = (data: Liquidation) => void;
type LiquidationLevelsCallback = (data: LiquidationLevels) => void;
type CascadeEventCallback = (data: CascadeEvent) => void;
type TradeSignalCallback = (data: TradeSignal) => void;
type PredictionSignalCallback = (data: PredictionSignal) => void;

class SocketService {
    private ws: WebSocket | null = null;
    private candleListeners: CandleCallback[] = [];
    private liquidationListeners: LiquidationCallback[] = [];
    private liquidationLevelsListeners: LiquidationLevelsCallback[] = [];
    private cascadeEventListeners: CascadeEventCallback[] = [];

    private tradeSignalListeners: TradeSignalCallback[] = [];
    private predictionSignalListeners: PredictionSignalCallback[] = [];
    private reconnectTimer: number | null = null;

    connect() {
        if (this.ws) return;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.hostname === 'localhost' ? 'localhost:3000' : window.location.host;
        const url = `${protocol}//${host}`;

        console.log('Connecting to WS:', url);
        this.ws = new WebSocket(url);

        this.ws.onopen = () => {
            console.log('Connected to WS');
            if (this.reconnectTimer) {
                clearTimeout(this.reconnectTimer);
                this.reconnectTimer = null;
            }
        };

        this.ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                if (msg.event === 'candle') {
                    // Backend sends: {event: 'candle', symbol, timeframe, data: candle}
                    // Frontend expects: {symbol, timeframe, candle}
                    const candleUpdate = {
                        symbol: msg.symbol,
                        timeframe: msg.timeframe,
                        candle: msg.data
                    };
                    this.candleListeners.forEach((cb) => cb(candleUpdate));
                } else if (msg.event === 'liquidation') {
                    this.liquidationListeners.forEach((cb) => cb(msg.data));
                } else if (msg.event === 'liquidationLevels') {
                    this.liquidationLevelsListeners.forEach((cb) => cb(msg.data));
                } else if (msg.event === 'cascadeEvent') {
                    this.cascadeEventListeners.forEach((cb) => cb(msg.data));
                } else if (msg.event === 'tradeSignal') {
                    this.tradeSignalListeners.forEach((cb) => cb(msg.data));

                } else if (msg.event === 'predictionSignal') {
                    this.predictionSignalListeners.forEach((cb) => cb(msg.data));
                }
            } catch (err) {
                console.error('Error parsing WS message', err);
            }
        };

        this.ws.onclose = () => {
            console.log('WS closed');
            this.ws = null;
            this.scheduleReconnect();
        };
    }

    subscribe(timeframe: Timeframe) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ event: 'subscribe', data: { timeframe } }));
        }
    }

    onCandle(callback: CandleCallback) {
        this.candleListeners.push(callback);
        return () => {
            this.candleListeners = this.candleListeners.filter(cb => cb !== callback);
        };
    }

    onLiquidation(callback: LiquidationCallback): () => void {
        this.liquidationListeners.push(callback);
        return () => {
            const index = this.liquidationListeners.indexOf(callback);
            if (index > -1) {
                this.liquidationListeners.splice(index, 1);
            }
        };
    }

    onLiquidationLevels(callback: LiquidationLevelsCallback): () => void {
        this.liquidationLevelsListeners.push(callback);
        return () => {
            const index = this.liquidationLevelsListeners.indexOf(callback);
            if (index > -1) {
                this.liquidationLevelsListeners.splice(index, 1);
            }
        };
    }

    onCascadeEvent(callback: CascadeEventCallback): () => void {
        this.cascadeEventListeners.push(callback);
        return () => {
            const index = this.cascadeEventListeners.indexOf(callback);
            if (index > -1) {
                this.cascadeEventListeners.splice(index, 1);
            }
        };
    }

    onTradeSignal(callback: TradeSignalCallback): () => void {
        this.tradeSignalListeners.push(callback);
        return () => {
            const index = this.tradeSignalListeners.indexOf(callback);
            if (index > -1) {
                this.tradeSignalListeners.splice(index, 1);
            }
        };
    }

    onPredictionSignal(callback: PredictionSignalCallback): () => void {
        this.predictionSignalListeners.push(callback);
        return () => {
            const index = this.predictionSignalListeners.indexOf(callback);
            if (index > -1) {
                this.predictionSignalListeners.splice(index, 1);
            }
        };
    }

    disconnect() {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    private scheduleReconnect() {
        if (this.reconnectTimer) return;
        this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, 5000);
    }
}

export const socketService = new SocketService();
