import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { Candle } from './entities/candle.entity';
import { Liquidation } from './entities/liquidation.entity';

@Injectable()
export class CleanupService {
    private readonly logger = new Logger(CleanupService.name);

    constructor(
        @InjectRepository(Candle)
        private readonly candleRepo: Repository<Candle>,
        @InjectRepository(Liquidation)
        private readonly liquidationRepo: Repository<Liquidation>,
    ) { }

    @Cron(CronExpression.EVERY_HOUR)
    async handleCleanup() {
        this.logger.log('Running database cleanup...');

        // Retention period: 24 hours
        const retentionMs = 24 * 60 * 60 * 1000;
        const cutoffTimeMs = Date.now() - retentionMs;
        const cutoffTimeSec = Math.floor(cutoffTimeMs / 1000);

        try {
            const candlesDeleted = await this.candleRepo.delete({
                time: LessThan(cutoffTimeSec),
            });
            this.logger.log(`Deleted ${candlesDeleted.affected} old candles.`);

            const liquidationsDeleted = await this.liquidationRepo.delete({
                time: LessThan(cutoffTimeMs),
            });
            this.logger.log(`Deleted ${liquidationsDeleted.affected} old liquidations.`);
        } catch (err) {
            this.logger.error('Error during cleanup', err);
        }
    }
}
