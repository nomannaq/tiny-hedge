import { Controller, Get, Query, Param } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan } from 'typeorm';
import { Liquidation } from '../database/entities/liquidation.entity';

@Controller('liquidations')
export class LiquidationController {
    constructor(
        @InjectRepository(Liquidation)
        private readonly liquidationRepo: Repository<Liquidation>,
    ) { }

    @Get(':symbol')
    async getLiquidations(
        @Param('symbol') symbol: string,
        @Query('limit') limit?: string,
    ) {
        const maxLimit = limit ? Math.min(parseInt(limit, 10), 1000) : 100;

        return await this.liquidationRepo.find({
            where: { symbol: symbol.toUpperCase() },
            order: { time: 'DESC' },
            take: maxLimit,
        });
    }

    @Get('stats/summary')
    async getStats() {
        const stats = await this.liquidationRepo
            .createQueryBuilder('liq')
            .select('liq.symbol', 'symbol')
            .addSelect('COUNT(*)', 'count')
            .addSelect('SUM(liq.amount)', 'totalAmount')
            .addSelect('MIN(liq.time)', 'firstTime')
            .addSelect('MAX(liq.time)', 'lastTime')
            .groupBy('liq.symbol')
            .getRawMany();

        return stats;
    }
}
