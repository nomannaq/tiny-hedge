import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { Candle } from './entities/candle.entity';
import { Liquidation } from './entities/liquidation.entity';
import { CascadeEventEntity } from './entities/cascade-event.entity';
import { CleanupService } from './cleanup.service';

@Module({
    imports: [
        ScheduleModule.forRoot(),
        TypeOrmModule.forRoot({
            type: 'sqlite',
            database: 'data.db',
            entities: [Candle, Liquidation, CascadeEventEntity],
            synchronize: true, // Auto-create tables (dev only, but fine for this)
        }),
        TypeOrmModule.forFeature([Candle, Liquidation, CascadeEventEntity]),
    ],
    providers: [CleanupService],
    exports: [TypeOrmModule],
})
export class DatabaseModule { }
