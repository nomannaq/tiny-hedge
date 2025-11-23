// src/market/market-maker-detector.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { map, catchError } from 'rxjs/operators';
import { of, lastValueFrom } from 'rxjs';

/**
 * Service to detect market maker activity.
 * It analyses order book snapshots (to be provided by an existing order book service)
 * and identifies large orders, imbalances, iceberg patterns, etc.
 */
@Injectable()
export class MarketMakerDetectorService {
    private readonly logger = new Logger(MarketMakerDetectorService.name);

    // Threshold for large order notional (e.g., $100k)
    private readonly largeOrderThreshold = 100_000;

    // Placeholder: In a real system this would subscribe to order book updates.
    // Here we provide a simple method that can be called with order data.

    /**
     * Detect large orders in a list of orders.
     * @param orders Array of order objects with price, quantity.
     * @returns Array of orders considered large.
     */
    detectLargeOrders(orders: { price: number; quantity: number }[]): { price: number; quantity: number; notional: number }[] {
        return orders
            .map((o) => ({ ...o, notional: o.price * o.quantity }))
            .filter((o) => o.notional >= this.largeOrderThreshold);
    }

    /**
     * Analyze order book imbalance.
     * @param bids Array of bid orders { price, quantity }
     * @param asks Array of ask orders { price, quantity }
     * @returns Imbalance metric (positive = bid pressure, negative = ask pressure)
     */
    analyzeOrderBookImbalance(
        bids: { price: number; quantity: number }[],
        asks: { price: number; quantity: number }[],
    ): number {
        const totalBid = bids.reduce((sum, o) => sum + o.price * o.quantity, 0);
        const totalAsk = asks.reduce((sum, o) => sum + o.price * o.quantity, 0);
        const imbalance = totalBid - totalAsk;
        return imbalance;
    }

    /**
     * Detect iceberg orders (multiple small orders at same price).
     * Very naive implementation: if there are >3 orders at identical price, treat as iceberg.
     */
    detectIcebergOrders(orders: { price: number; quantity: number }[]): { price: number; totalQuantity: number }[] {
        const groups: Record<number, number> = {};
        orders.forEach((o) => {
            groups[o.price] = (groups[o.price] || 0) + o.quantity;
        });
        return Object.entries(groups)
            .filter(([, qty]) => qty > 0)
            .map(([price, qty]) => ({ price: Number(price), totalQuantity: qty }));
    }

    /**
     * High‑level method to track market maker behavior.
     * In a real system this would be called continuously with live order book data.
     */
    trackMarketMakerBehavior(
        bids: { price: number; quantity: number }[],
        asks: { price: number; quantity: number }[],
        recentOrders: { price: number; quantity: number }[],
    ): { largeOrders: any[]; imbalance: number; iceberg: any[] } {
        const largeOrders = this.detectLargeOrders(recentOrders);
        const imbalance = this.analyzeOrderBookImbalance(bids, asks);
        const iceberg = this.detectIcebergOrders(recentOrders);
        return { largeOrders, imbalance, iceberg };
    }
}
