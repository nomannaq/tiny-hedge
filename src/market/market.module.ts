// src/market/market.module.ts
import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { BinanceService } from './binance.service';
import { CandleAggregationService } from './candle-aggregator.service';
import { MarketGateway } from './market.gateway';
import { MarketController } from './market.controller';
import { LiquidationController } from './liquidation.controller';
import { LiquidationLevelsService } from './liquidation-levels.service';
import { CascadeDetectionService } from './cascade-detection.service';
import { DatabaseModule } from '../database/database.module';
import { OIAnalyzerService } from './oi-analyzer.service';
import { MarketMakerDetectorService } from './market-maker-detector.service';
import { SpoofingDetectorService } from './spoofing-detector.service';
import { LiquidationPredictorService } from './liquidation-predictor.service';
import { PredictionSignalService } from './prediction-signal.service';

@Module({
    imports: [DatabaseModule, HttpModule],
    providers: [
        BinanceService,
        CandleAggregationService,
        MarketGateway,
        LiquidationLevelsService,
        CascadeDetectionService,
        OIAnalyzerService,
        MarketMakerDetectorService,
        SpoofingDetectorService,
        LiquidationPredictorService,
        PredictionSignalService,
    ],
    controllers: [MarketController, LiquidationController],
})
export class MarketModule { }
