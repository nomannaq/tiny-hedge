import { Controller, Get, Query, Param, BadRequestException } from '@nestjs/common';
import { CandleAggregationService } from './candle-aggregator.service';
import { CascadeDetectionService } from './cascade-detection.service';
import { Timeframe } from './types';

@Controller('candles')
export class MarketController {
    constructor(
        private readonly candleService: CandleAggregationService,
        private readonly cascadeService: CascadeDetectionService
    ) { }

    @Get(':symbol')
    getHistory(@Param('symbol') symbol: string, @Query('tf') tf: string) {
        if (!['1m', '5m', '15m', '1h'].includes(tf)) {
            throw new BadRequestException('Invalid timeframe. Use 1m, 5m, 15m, or 1h.');
        }
        return this.candleService.getHistory(symbol, tf as Timeframe);
    }

    @Get('cascades/recent')
    async getRecentCascades(@Query('limit') limit: number = 10) {
        return this.cascadeService.getRecentCascades(limit);
    }
}
