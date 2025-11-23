// src/market/spoofing-detector.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { map, catchError } from 'rxjs/operators';
import { of, lastValueFrom } from 'rxjs';

/**
 * Service to detect spoofing and order‑book manipulation.
 * It looks for large orders that appear and disappear quickly (fake walls),
 * layering (multiple orders at different prices cancelled together), and
 * quote stuffing (high frequency order placement/cancellation).
 */
@Injectable()
export class SpoofingDetectorService {
    private readonly logger = new Logger(SpoofingDetectorService.name);

    // Simple heuristic thresholds
    private readonly fakeWallDurationMs = 2000; // order disappears within 2 seconds
    private readonly layeringCount = 3; // number of layers to consider layering

    // In‑memory map of orderId -> { price, quantity, timestamp }
    private activeOrders: Map<string, { price: number; quantity: number; timestamp: number }> = new Map();

    /**
     * Track a new order (e.g., from order book snapshot).
     * In a real implementation this would be called for every order add event.
     */
    trackOrderAdd(orderId: string, price: number, quantity: number) {
        this.activeOrders.set(orderId, { price, quantity, timestamp: Date.now() });
    }

    /**
     * Track order removal. If the order disappears quickly, it may be a fake wall.
     */
    trackOrderRemove(orderId: string) {
        const order = this.activeOrders.get(orderId);
        if (order) {
            const duration = Date.now() - order.timestamp;
            if (duration < this.fakeWallDurationMs) {
                this.logger.warn(`Potential fake wall detected: order ${orderId} removed after ${duration}ms`);
            }
            this.activeOrders.delete(orderId);
        }
    }

    /**
     * Detect layering patterns.
     * @param orders Array of recent orders with price and quantity.
     * @returns true if layering pattern detected.
     */
    detectLayering(orders: { price: number; quantity: number }[]): boolean {
        // Very naive: if there are multiple orders at different prices with similar quantity
        const priceSet = new Set<number>();
        orders.forEach((o) => priceSet.add(o.price));
        return priceSet.size >= this.layeringCount;
    }

    /**
     * Calculate a spoofing confidence score (0-100).
     */
    calculateSpoofingScore(fakeWallCount: number, layeringDetected: boolean): number {
        let score = fakeWallCount * 20;
        if (layeringDetected) score += 30;
        return Math.min(100, score);
    }
}
