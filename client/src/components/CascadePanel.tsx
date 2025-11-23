import React, { useEffect, useState } from 'react';
import { socketService, CascadeEvent } from '../services/socket';

interface CascadePanelProps {
    symbol: string;
}

export const CascadePanel: React.FC<CascadePanelProps> = ({ symbol }) => {
    const [activeCascade, setActiveCascade] = useState<CascadeEvent | null>(null);
    const [recentCascades, setRecentCascades] = useState<CascadeEvent[]>([]);

    // Fetch recent cascades on mount
    useEffect(() => {
        fetch(`/candles/cascades/recent?limit=10`)
            .then(res => res.json())
            .then(data => setRecentCascades(data))
            .catch(err => console.error('Failed to fetch recent cascades:', err));
    }, []);

    useEffect(() => {
        // When a cascade ends (returns to NORMAL), refresh the list
        const unsubscribeCascade = socketService.onCascadeEvent((cascade) => {
            if (cascade.symbol.toLowerCase() === symbol.toLowerCase()) {
                setActiveCascade(cascade);

                if (cascade.state === 'NORMAL') {
                    setTimeout(() => {
                        setActiveCascade(null);
                        // Refresh recent list
                        fetch(`/candles/cascades/recent?limit=10`)
                            .then(res => res.json())
                            .then(data => setRecentCascades(data));
                    }, 3000);
                }
            }
        });

        return () => {
            unsubscribeCascade();
        };
    }, [symbol]);

    const getStateColor = (state: string) => {
        switch (state) {
            case 'ELEVATED': return 'text-yellow-400 bg-yellow-400/10';
            case 'CASCADE': return 'text-orange-400 bg-orange-400/10';
            case 'EXTREME_CASCADE': return 'text-red-500 bg-red-500/10';
            case 'SLOWING': return 'text-blue-400 bg-blue-400/10';
            default: return 'text-gray-400 bg-gray-400/10';
        }
    };

    const formatVolume = (volume: number) => {
        if (volume >= 1000000) return `$${(volume / 1000000).toFixed(2)}M`;
        if (volume >= 1000) return `$${(volume / 1000).toFixed(1)}K`;
        return `$${volume.toFixed(0)}`;
    };

    return (
        <div className="w-80 bg-[#131722] border-l border-[#2B2B43] flex flex-col h-full overflow-hidden">
            {/* Header */}
            <div className="p-3 border-b border-[#2B2B43] bg-[#1E222D]">
                <h3 className="font-semibold text-[#D1D4DC]">Cascade Detection</h3>
                <p className="text-xs text-[#787B86] mt-1">{symbol}</p>
            </div>

            {/* Active Cascade */}
            <div className="p-3 border-b border-[#2B2B43]">
                <div className="text-xs font-medium text-[#787B86] mb-2">Active Cascade</div>
                {activeCascade ? (
                    <div className="space-y-2">
                        <div className={`px-2 py-1 rounded text-xs font-medium ${getStateColor(activeCascade.state)}`}>
                            {activeCascade.state.replace('_', ' ')}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                                <div className="text-[#787B86]">Velocity</div>
                                <div className="text-[#D1D4DC] font-medium">{activeCascade.velocity.toFixed(1)}/min</div>
                            </div>
                            <div>
                                <div className="text-[#787B86]">Multiplier</div>
                                <div className="text-[#D1D4DC] font-medium">{activeCascade.velocityMultiplier.toFixed(1)}x</div>
                            </div>
                            <div>
                                <div className="text-[#787B86]">Volume</div>
                                <div className="text-[#D1D4DC] font-medium">{formatVolume(activeCascade.totalVolume)}</div>
                            </div>
                            <div>
                                <div className="text-[#787B86]">Duration</div>
                                <div className="text-[#D1D4DC] font-medium">{activeCascade.duration.toFixed(0)}s</div>
                            </div>
                        </div>

                        {/* Score Bar */}
                        <div>
                            <div className="flex justify-between text-xs mb-1">
                                <span className="text-[#787B86]">Score</span>
                                <span className="text-[#D1D4DC] font-medium">{activeCascade.score}/100</span>
                            </div>
                            <div className="h-2 bg-[#2A2E39] rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-yellow-500 to-red-500 transition-all duration-300"
                                    style={{ width: `${activeCascade.score}%` }}
                                />
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="text-xs text-[#787B86] text-center py-4">
                        No active cascade
                    </div>
                )}
            </div>

            {/* Recent Cascades History */}
            <div className="flex-1 overflow-y-auto">
                <div className="p-3">
                    <div className="text-xs font-medium text-[#787B86] mb-2">Recent Cascades</div>
                    {recentCascades.length > 0 ? (
                        <div className="space-y-2">
                            {recentCascades.map((cascade) => (
                                <div key={cascade.id} className="bg-[#1E222D] rounded p-2 border border-[#2B2B43]">
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="text-xs text-[#D1D4DC] font-medium">
                                            {new Date(cascade.timestamp).toLocaleTimeString()}
                                        </div>
                                        <div className={`px-2 py-0.5 rounded text-xs font-medium ${getStateColor(cascade.state)}`}>
                                            {cascade.state.replace('_', ' ')}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-1 text-xs">
                                        <div className="flex justify-between">
                                            <span className="text-[#787B86]">Vol</span>
                                            <span className="text-[#D1D4DC]">{formatVolume(cascade.totalVolume)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-[#787B86]">Dur</span>
                                            <span className="text-[#D1D4DC]">{cascade.duration.toFixed(0)}s</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-[#787B86]">Mult</span>
                                            <span className="text-[#D1D4DC]">{cascade.velocityMultiplier.toFixed(1)}x</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-[#787B86]">Score</span>
                                            <span className="text-[#D1D4DC]">{cascade.score}</span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-xs text-[#787B86] text-center py-4">
                            No recent cascades
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
