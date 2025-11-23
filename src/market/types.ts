export interface BinanceKline {
    t: number; // Kline start time
    T: number; // Kline close time
    s: string; // Symbol
    i: string; // Interval
    f: number; // First trade ID
    L: number; // Last trade ID
    o: string; // Open price
    c: string; // Close price
    h: string; // High price
    l: string; // Low price
    v: string; // Base asset volume
    n: number; // Number of trades
    x: boolean; // Is this kline closed?
    q: string; // Quote asset volume
    V: string; // Taker buy base asset volume
    Q: string; // Taker buy quote asset volume
    B: string; // Ignore
}

export interface BinanceTrade {
    e: string; // Event type
    E: number; // Event time
    s: string; // Symbol
    t: number; // Trade ID
    p: string; // Price
    q: string; // Quantity
    b: number; // Buyer order ID
    a: number; // Seller order ID
    T: number; // Trade time
    m: boolean; // Is the buyer the market maker?
    M: boolean; // Ignore
}

export interface Candle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface Trade {
    time: number;
    price: number;
    amount: number;
    side: 'buy' | 'sell';
}

export type Timeframe = '1m' | '5m' | '15m' | '1h';

export interface BinanceLiquidation {
    e: string; // Event type
    E: number; // Event time
    o: {
        s: string; // Symbol
        S: string; // Side
        o: string; // Order Type
        f: string; // Time in Force
        q: string; // Original Quantity
        p: string; // Price
        ap: string; // Average Price
        X: string; // Order Status
        l: string; // Last Filled Quantity
        z: string; // Accumulated Filled Quantity
        T: number; // Trade Time
    };
}

export interface Liquidation {
    time: number;
    symbol: string;
    side: 'Long' | 'Short'; // Liquidated side (opposite of trade side)
    price: number;
    amount: number; // In USD (price * quantity)
}
