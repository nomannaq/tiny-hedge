// src/market/liquidation-predictor.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { OIAnalyzerService } from './oi-analyzer.service';

/**
 * Service to predict future liquidation zones and cascade probability.
 * This is a simplified implementation that uses OI distribution to estimate risk.
 */
@Injectable()
export class LiquidationPredictorService {
    private readonly logger = new Logger(LiquidationPredictorService.name);

    constructor(private readonly oiAnalyzer: OIAnalyzerService) { }

    /**
     * Estimate probability of a liquidation cascade for a symbol.
     * Returns a value between 0 and 100.
     */
    estimateCascadeProbability(symbol: string): number {
        // Simple heuristic: high OI change magnitude increases cascade risk.
        const oiChange = Math.abs(this.oiAnalyzer.calculateOIChange(5));
        const probability = Math.min(100, Math.round(oiChange * 2)); // scale factor
        return probability;
    }

    /**
     * Calculate liquidation zones based on OI concentration.
     * Placeholder returns empty array – to be implemented with order book data.
     */
    calculateLiquidationZones(symbol: string): number[] {
        return [];
    }
}
