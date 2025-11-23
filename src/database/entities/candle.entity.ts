import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity()
export class Candle {
    @PrimaryColumn()
    symbol: string;

    @PrimaryColumn({ type: 'integer' })
    time: number; // Unix timestamp in seconds

    @Column('float')
    open: number;

    @Column('float')
    high: number;

    @Column('float')
    low: number;

    @Column('float')
    close: number;

    @Column('float')
    volume: number;
}
