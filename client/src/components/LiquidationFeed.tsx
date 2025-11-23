import React, { useEffect, useState, useRef } from 'react';
import { socketService } from '../services/socket';

interface Liquidation {
    time: number;
    symbol: string;
    side: 'Long' | 'Short';
    price: number;
    amount: number;
}

interface LiquidationFeedProps {
    symbol: string;
}

export const LiquidationFeed: React.FC<LiquidationFeedProps> = ({ symbol }) => {
    const [liquidations, setLiquidations] = useState<Liquidation[]>([]);
    const [filter, setFilter] = useState<'All' | '10K' | '100K' | '1M'>('All');
    const listRef = useRef<HTMLDivElement>(null);

    // Load historical liquidations from database on mount and symbol change
    useEffect(() => {
        const loadHistory = async () => {
            try {
                const response = await fetch(`http://localhost:3000/liquidations/${symbol.toLowerCase()}?limit=50`);
                if (response.ok) {
                    const data = await response.json();
                    setLiquidations(data);
                }
            } catch (err) {
                console.error('Failed to load historical liquidations:', err);
            }
        };

        loadHistory();
    }, [symbol]);

    // Subscribe to live liquidations via WebSocket
    useEffect(() => {
        const unsubscribe = socketService.onLiquidation((data) => {
            // Filter by symbol
            if (data.symbol.toLowerCase() !== symbol.toLowerCase()) return;

            setLiquidations(prev => {
                // Check if this liquidation already exists (avoid duplicates)
                const exists = prev.some(liq => liq.time === data.time && liq.price === data.price);
                if (exists) return prev;

                const newList = [data, ...prev].slice(0, 50);
                return newList;
            });
        });

        return () => {
            unsubscribe();
        };
    }, [symbol]);

    const formatTime = (timestamp: number) => {
        const date = new Date(timestamp);
        return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
    };

    const formatAmount = (amount: number) => {
        if (amount >= 1000000) return `$${(amount / 1000000).toFixed(1)} M`;
        if (amount >= 1000) return `$${(amount / 1000).toFixed(1)} K`;
        return `$${amount.toFixed(0)}`;
    };

    const formatPrice = (price: number) => {
        return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price);
    };

    const filteredLiquidations = liquidations.filter(liq => {
        if (filter === 'All') return true;
        if (filter === '10K') return liq.amount >= 10000;
        if (filter === '100K') return liq.amount >= 100000;
        if (filter === '1M') return liq.amount >= 1000000;
        return true;
    });

    return (
        <div className="h-full flex flex-col bg-[#131722] border-l border-[#2B2B43] w-96">
            <div className="p-3 border-b border-[#2B2B43] bg-[#1E222D]">
                <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold text-[#D1D4DC]">Live Liquidations</span>
                    <span className="text-xs text-[#787B86] font-normal">{symbol}</span>
                </div>
                <div className="flex gap-2 text-xs font-medium">
                    {(['All', '10K', '100K', '1M'] as const).map((f) => (
                        <button
                            key={f}
                            onClick={() => setFilter(f)}
                            className={`px-2 py-1 rounded transition-colors ${filter === f
                                ? 'bg-[#2962FF] text-white'
                                : 'text-[#787B86] hover:text-[#D1D4DC] hover:bg-[#2A2E39]'
                                }`}
                        >
                            {f}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar" ref={listRef}>
                <div className="grid grid-cols-5 gap-2 p-2 text-xs text-[#787B86] border-b border-[#2B2B43] sticky top-0 bg-[#131722] z-10 font-medium">
                    <div className="col-span-1">Time</div>
                    <div className="col-span-1">Side</div>
                    <div className="col-span-2 text-right">Price</div>
                    <div className="col-span-1 text-right">Amount</div>
                </div>

                {filteredLiquidations.map((liq, i) => {
                    const isLong = liq.side === 'Long';
                    const colorClass = isLong ? 'text-[#ef5350]' : 'text-[#26a69a]';
                    const sideText = isLong ? 'Long' : 'Short';

                    return (
                        <div key={`${liq.time}-${i}`} className="grid grid-cols-5 gap-2 p-2 text-xs hover:bg-[#2A2E39] transition-colors border-b border-[#2B2B43]/30 items-center">
                            <div className="text-[#787B86] col-span-1 font-mono">{formatTime(liq.time)}</div>
                            <div className={`${colorClass} col-span-1 font-medium flex items-center gap-1`}>
                                {sideText}
                            </div>
                            <div className="text-[#D1D4DC] col-span-2 text-right font-mono tracking-tight">{formatPrice(liq.price)}</div>
                            <div className="text-[#D1D4DC] col-span-1 text-right font-medium">{formatAmount(liq.amount)}</div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
