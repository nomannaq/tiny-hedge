import { Entity, Column, PrimaryGeneratedColumn, Index } from 'typeorm';

@Entity()
export class Liquidation {
    @PrimaryGeneratedColumn()
    id: number;

    @Index()
    @Column()
    symbol: string;

    @Index()
    @Column({ type: 'integer' })
    time: number; // Unix timestamp in milliseconds

    @Column()
    side: 'Long' | 'Short';

    @Column('float')
    price: number;

    @Column('float')
    amount: number;
}
