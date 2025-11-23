import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Subject } from 'rxjs';
import { CascadeEventEntity } from '../database/entities/cascade-event.entity';
import { PredictionSignalService } from './prediction-signal.service';

// Cascade States
export enum CascadeState {
    NORMAL = 'NORMAL',
    ELEVATED = 'ELEVATED',
    CASCADE = 'CASCADE',
    EXTREME_CASCADE = 'EXTREME_CASCADE',
    SLOWING = 'SLOWING'
}

// Signal Confidence
export enum SignalConfidence {
    HIGH = 'HIGH',
    MEDIUM = 'MEDIUM',
    LOW = 'LOW'
}

// Trade Signal
export interface TradeSignal {
    id: string;
    timestamp: number;
    symbol: string;
    side: 'LONG' | 'SHORT';
    confidence: SignalConfidence;
    entry: number;
    stopLoss: number;
    target1: number;
    target2: number;
    target3: number;
    cascadeScore: number;
    velocityMultiplier: number;
    reason: string;
}

// Cascade Event
export interface CascadeEvent {
    id: string;
    timestamp: number;
    symbol: string;
    state: CascadeState;
    velocity: number; // liquidations per minute
    baselineVelocity: number;
    velocityMultiplier: number;
    totalVolume: number; // USD
    duration: number; // seconds
    score: number; // 0-100
    signal?: TradeSignal;
}

interface LiquidationData {
    time: number;
    symbol: string;
    side: 'Long' | 'Short';
    price: number;
    amount: number;
}

@Injectable()
export class CascadeDetectionService {
    private readonly logger = new Logger(CascadeDetectionService.name);

    // Event emitters
    public readonly cascadeEvent$ = new Subject<CascadeEvent>();
    public readonly tradeSignal$ = new Subject<TradeSignal>();

    // Data storage
    private liquidations: Map<string, LiquidationData[]> = new Map(); // symbol -> liquidations
    private currentState: Map<string, CascadeState> = new Map();
    private cascadeStartTime: Map<string, number> = new Map();
    private activeCascades: Map<string, CascadeEvent> = new Map();

    // Configuration
    private readonly WINDOW_1MIN = 60 * 1000; // 1 minute
    private readonly WINDOW_10MIN = 10 * 60 * 1000; // 10 minutes
    private readonly CLEANUP_INTERVAL = 60 * 1000; // Clean old data every minute

    // Thresholds
    private readonly VELOCITY_THRESHOLDS = {
        ELEVATED: 2.0,      // 2x baseline
        CASCADE: 3.5,       // 3.5x baseline
        EXTREME: 5.0,       // 5x baseline
        SLOWING: 1.5        // Below this when in cascade
    };

    private readonly MIN_BASELINE_LIQUIDATIONS = 3; // Minimum liquidations for valid baseline
    private readonly MIN_CASCADE_VOLUME = 10000; // Lowered to $10k for better visibility
    private readonly MIN_CASCADE_DURATION = 5; // Lowered to 5s

    constructor(
        @InjectRepository(CascadeEventEntity)
        private readonly cascadeRepo: Repository<CascadeEventEntity>,
        private readonly predictionSignalService: PredictionSignalService, // Inject
    ) {
        // Start cleanup timer
        setInterval(() => this.cleanup(), this.CLEANUP_INTERVAL);
        this.logger.log('Cascade Detection Service initialized');
    }

    /**
     * Process incoming liquidation
     */
    processLiquidation(liq: LiquidationData) {
        const symbol = liq.symbol;

        // Initialize if needed
        if (!this.liquidations.has(symbol)) {
            this.liquidations.set(symbol, []);
            this.currentState.set(symbol, CascadeState.NORMAL);
        }

        // Add liquidation
        this.liquidations.get(symbol)!.push(liq);

        // Calculate metrics
        const velocity = this.calculateVelocity(symbol);
        const baseline = this.calculateBaseline(symbol);
        const multiplier = baseline > 0 ? velocity / baseline : 0;

        // Update state machine
        const newState = this.updateState(symbol, multiplier);

        // Check for cascade
        if (newState !== CascadeState.NORMAL) {
            this.handleCascadeState(symbol, newState, velocity, baseline, multiplier);
        }
    }

    /**
     * Calculate liquidations per minute (1-min rolling window)
     */
    private calculateVelocity(symbol: string): number {
        const now = Date.now();
        const cutoff = now - this.WINDOW_1MIN;
        const recentLiqs = this.liquidations.get(symbol)!.filter(l => l.time >= cutoff);

        return recentLiqs.length; // liquidations per minute
    }

    /**
     * Calculate baseline velocity (10-min rolling average)
     */
    private calculateBaseline(symbol: string): number {
        const now = Date.now();
        const cutoff = now - this.WINDOW_10MIN;
        const liqs = this.liquidations.get(symbol)!.filter(l => l.time >= cutoff);

        if (liqs.length < this.MIN_BASELINE_LIQUIDATIONS) {
            return 0; // Not enough data
        }

        // Calculate average liquidations per minute over 10 minutes
        const minutes = (now - cutoff) / (60 * 1000);
        return liqs.length / minutes;
    }

    /**
     * Update state machine based on velocity multiplier
     */
    private updateState(symbol: string, multiplier: number): CascadeState {
        const currentState = this.currentState.get(symbol)!;
        let newState = currentState;

        // State transitions
        if (multiplier >= this.VELOCITY_THRESHOLDS.EXTREME) {
            newState = CascadeState.EXTREME_CASCADE;
        } else if (multiplier >= this.VELOCITY_THRESHOLDS.CASCADE) {
            newState = CascadeState.CASCADE;
        } else if (multiplier >= this.VELOCITY_THRESHOLDS.ELEVATED) {
            newState = CascadeState.ELEVATED;
        } else if (multiplier < this.VELOCITY_THRESHOLDS.SLOWING &&
            (currentState === CascadeState.CASCADE || currentState === CascadeState.EXTREME_CASCADE)) {
            newState = CascadeState.SLOWING;
        } else if (multiplier < this.VELOCITY_THRESHOLDS.ELEVATED) {
            newState = CascadeState.NORMAL;
        }

        // Track cascade start time
        if (newState !== CascadeState.NORMAL && currentState === CascadeState.NORMAL) {
            this.cascadeStartTime.set(symbol, Date.now());
            this.logger.log(`Cascade started for ${symbol}`);
        }

        // Reset on return to normal
        if (newState === CascadeState.NORMAL && currentState !== CascadeState.NORMAL) {
            // Save completed cascade to DB
            const completedCascade = this.activeCascades.get(symbol);
            if (completedCascade) {
                this.saveCascadeEvent(completedCascade);

                // Generate Reversal Signal
                // If Longs liquidated (price down), signal LONG
                // If Shorts liquidated (price up), signal SHORT
                // Determine dominant side from recent liquidations
                const cutoff = Date.now() - this.WINDOW_1MIN;
                const recentLiqs = this.liquidations.get(symbol)!.filter(l => l.time >= cutoff);
                const longVol = recentLiqs.filter(l => l.side === 'Long').reduce((s, l) => s + l.amount, 0);
                const shortVol = recentLiqs.filter(l => l.side === 'Short').reduce((s, l) => s + l.amount, 0);

                const dominantSide = longVol > shortVol ? 'Long' : 'Short';
                const signalDirection = dominantSide === 'Long' ? 'LONG' : 'SHORT';

                // Emit signal via PredictionSignalService (or a new event)
                // For simplicity, we'll emit a 'reversalSignal' event via a Subject if we had one,
                // or just use the existing tradeSignal$ but marked as reversal.
                // Let's use a new property on CascadeEvent or a new event stream.
                // Actually, the user wants it plotted on the chart.
                // Let's emit a trade signal with a specific reason.

                const signal: TradeSignal = {
                    id: `reversal-${Date.now()}`,
                    timestamp: Date.now(),
                    symbol,
                    side: signalDirection,
                    confidence: SignalConfidence.HIGH,
                    entry: 0, // Current price (handled by frontend)
                    stopLoss: 0,
                    target1: 0,
                    target2: 0,
                    target3: 0,
                    cascadeScore: completedCascade.score,
                    velocityMultiplier: completedCascade.velocityMultiplier,
                    reason: `Reversal after ${dominantSide} cascade`
                };

                this.tradeSignal$.next(signal);
            }

            this.cascadeStartTime.delete(symbol);
            this.activeCascades.delete(symbol);
            this.logger.log(`Cascade ended for ${symbol}`);
        }

        this.currentState.set(symbol, newState);
        return newState;
    }

    /**
     * Handle cascade state and generate events/signals
     */
    private handleCascadeState(
        symbol: string,
        state: CascadeState,
        velocity: number,
        baseline: number,
        multiplier: number
    ) {
        const startTime = this.cascadeStartTime.get(symbol) || Date.now();
        const duration = (Date.now() - startTime) / 1000; // seconds

        // Calculate total volume
        const cutoff = Date.now() - this.WINDOW_1MIN;
        const recentLiqs = this.liquidations.get(symbol)!.filter(l => l.time >= cutoff);
        const totalVolume = recentLiqs.reduce((sum, l) => sum + l.amount, 0);

        // Calculate cascade score
        const score = this.calculateCascadeScore(state, multiplier, totalVolume, duration);

        // Determine dominant side
        const longLiqs = recentLiqs.filter(l => l.side === 'Long');
        const shortLiqs = recentLiqs.filter(l => l.side === 'Short');
        const dominantSide = longLiqs.length > shortLiqs.length ? 'Long' : 'Short';

        // Create cascade event
        const cascadeEvent: CascadeEvent = {
            id: `${symbol}-${startTime}`,
            timestamp: Date.now(),
            symbol,
            state,
            velocity,
            baselineVelocity: baseline,
            velocityMultiplier: multiplier,
            totalVolume,
            duration,
            score
        };

        // Generate trade signal if conditions met
        // Generate trade signal if conditions met
        // DISABLED per user request: "do not show any signals for cascading"
        /*
        if (this.shouldGenerateSignal(state, score, duration, dominantSide)) {
            const signal = this.generateTradeSignal(
                symbol,
                dominantSide,
                multiplier,
                score,
                recentLiqs
            );
            cascadeEvent.signal = signal;
            this.tradeSignal$.next(signal);
        }
        */

        // Emit cascade event
        this.activeCascades.set(symbol, cascadeEvent);
        this.cascadeEvent$.next(cascadeEvent);
    }

    /**
     * Calculate cascade score (0-100)
     */
    private calculateCascadeScore(
        state: CascadeState,
        multiplier: number,
        volume: number,
        duration: number
    ): number {
        let score = 0;

        // State weight (0-40 points)
        const stateScores = {
            [CascadeState.NORMAL]: 0,
            [CascadeState.ELEVATED]: 10,
            [CascadeState.CASCADE]: 25,
            [CascadeState.EXTREME_CASCADE]: 40,
            [CascadeState.SLOWING]: 15
        };
        score += stateScores[state];

        // Velocity multiplier (0-30 points)
        score += Math.min(30, (multiplier - 1) * 6);

        // Volume (0-20 points)
        const volumeScore = Math.min(20, (volume / 1000000) * 10); // $1M = 10 points
        score += volumeScore;

        // Duration (0-10 points)
        const durationScore = Math.min(10, (duration / 60) * 5); // 2 min = 10 points
        score += durationScore;

        return Math.min(100, Math.round(score));
    }

    /**
     * Determine if signal should be generated
     */
    private shouldGenerateSignal(
        state: CascadeState,
        score: number,
        duration: number,
        dominantSide: string
    ): boolean {
        // Must be in CASCADE or EXTREME state
        if (state !== CascadeState.CASCADE && state !== CascadeState.EXTREME_CASCADE) {
            return false;
        }

        // Must have minimum score
        if (score < 60) return false;

        // Must have minimum duration
        if (duration < this.MIN_CASCADE_DURATION) return false;

        // Must have clear dominant side (80%+)
        return true;
    }

    /**
     * Generate trade signal
     */
    private generateTradeSignal(
        symbol: string,
        dominantSide: 'Long' | 'Short',
        multiplier: number,
        score: number,
        recentLiqs: LiquidationData[]
    ): TradeSignal {
        // Get current price (average of recent liquidations)
        const avgPrice = recentLiqs.reduce((sum, l) => sum + l.price, 0) / recentLiqs.length;

        // Signal is OPPOSITE of liquidation side
        const signalSide = dominantSide === 'Long' ? 'SHORT' : 'LONG';

        // Calculate confidence
        let confidence: SignalConfidence;
        if (score >= 80) confidence = SignalConfidence.HIGH;
        else if (score >= 65) confidence = SignalConfidence.MEDIUM;
        else confidence = SignalConfidence.LOW;

        // Calculate entry, stop loss, and targets
        const isLong = signalSide === 'LONG';
        const entry = avgPrice;
        const stopLoss = isLong ? entry * 0.985 : entry * 1.015; // 1.5% SL
        const target1 = isLong ? entry * 1.01 : entry * 0.99;    // 1% TP1
        const target2 = isLong ? entry * 1.02 : entry * 0.98;    // 2% TP2
        const target3 = isLong ? entry * 1.03 : entry * 0.97;    // 3% TP3

        const reason = `${dominantSide} cascade detected: ${multiplier.toFixed(1)}x velocity, score ${score}`;

        return {
            id: `${symbol}-${Date.now()}`,
            timestamp: Date.now(),
            symbol,
            side: signalSide,
            confidence,
            entry,
            stopLoss,
            target1,
            target2,
            target3,
            cascadeScore: score,
            velocityMultiplier: multiplier,
            reason
        };
    }

    /**
     * Cleanup old liquidation data
     */
    private cleanup() {
        const cutoff = Date.now() - this.WINDOW_10MIN;

        for (const [symbol, liqs] of this.liquidations.entries()) {
            const filtered = liqs.filter(l => l.time >= cutoff);
            this.liquidations.set(symbol, filtered);
        }
    }

    /**
     * Get active cascades
     */
    getActiveCascades(): CascadeEvent[] {
        return Array.from(this.activeCascades.values());
    }

    /**
     * Get current state for symbol
     */
    getCurrentState(symbol: string): CascadeState {
        return this.currentState.get(symbol) || CascadeState.NORMAL;
    }

    /**
     * Get recent cascades from database
     */
    async getRecentCascades(limit: number = 10): Promise<CascadeEvent[]> {
        const entities = await this.cascadeRepo.find({
            order: { timestamp: 'DESC' },
            take: limit
        });

        return entities.map(e => ({
            id: e.id,
            timestamp: e.timestamp,
            symbol: e.symbol,
            state: e.state as CascadeState,
            velocity: e.velocity,
            baselineVelocity: 0, // Not stored
            velocityMultiplier: e.velocityMultiplier,
            totalVolume: e.totalVolume,
            duration: e.duration,
            score: e.score
        }));
    }

    /**
     * Save cascade event to database
     */
    private async saveCascadeEvent(event: CascadeEvent) {
        try {
            const entity = this.cascadeRepo.create({
                id: event.id,
                timestamp: event.timestamp,
                symbol: event.symbol,
                state: event.state,
                velocity: event.velocity,
                velocityMultiplier: event.velocityMultiplier,
                totalVolume: event.totalVolume,
                duration: event.duration,
                score: event.score
            });
            await this.cascadeRepo.save(entity);
            this.logger.log(`Saved cascade event ${event.id} to DB`);
        } catch (err) {
            this.logger.error(`Failed to save cascade event: ${err.message}`);
        }
    }
}
