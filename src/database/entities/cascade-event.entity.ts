import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity('cascade_events')
export class CascadeEventEntity {
    @PrimaryColumn()
    id: string;

    @Column()
    timestamp: number;

    @Column()
    symbol: string;

    @Column()
    state: string;

    @Column('float')
    velocity: number;

    @Column('float')
    velocityMultiplier: number;

    @Column('float')
    totalVolume: number;

    @Column('float')
    duration: number;

    @Column('float')
    score: number;
}
