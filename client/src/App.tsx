import { useState } from 'react';
import { Chart } from './components/Chart';
import { LiquidationFeed } from './components/LiquidationFeed';
import { CascadePanel } from './components/CascadePanel';
import { PredictionIndicator } from './components/PredictionIndicator';
import './index.css';

function App() {
    const [timeframe, setTimeframe] = useState('5m');
    const [symbol, setSymbol] = useState('BTCUSDT');
    const [showHeatmap, setShowHeatmap] = useState(false);

    return (
        <div className="h-screen flex flex-col bg-[#131722]">
            {/* Header */}
            <div className="flex items-center justify-between p-3 border-b border-[#2B2B43] bg-[#1E222D]">
                <div className="flex items-center gap-4">
                    <h1 className="text-xl font-bold text-[#D1D4DC]">Liquidation Heatmap</h1>

                    {/* Symbol Switcher */}
                    <div className="flex gap-2">
                        {['BTC', 'ETH'].map((s) => (
                            <button
                                key={s}
                                onClick={() => setSymbol(`${s}USDT`)}
                                className={`px-3 py-1.5 text-sm font-medium rounded transition-colors ${symbol === `${s}USDT`
                                    ? 'bg-[#2962FF] text-white'
                                    : 'bg-[#2A2E39] text-[#787B86] hover:text-[#D1D4DC]'
                                    }`}
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    {/* Heatmap Toggle */}
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showHeatmap}
                            onChange={(e) => setShowHeatmap(e.target.checked)}
                            className="w-4 h-4 rounded border-[#2B2B43] bg-[#2A2E39] text-[#2962FF] focus:ring-[#2962FF] focus:ring-offset-0"
                        />
                        <span className="text-sm text-[#D1D4DC]">Liquidation Levels</span>
                    </label>

                    {/* Timeframe Switcher */}
                    <div className="flex gap-2">
                        {['1m', '5m', '15m', '1h'].map((tf) => (
                            <button
                                key={tf}
                                onClick={() => setTimeframe(tf)}
                                className={`px-3 py-1.5 text-sm font-medium rounded transition-colors ${timeframe === tf
                                    ? 'bg-[#2962FF] text-white'
                                    : 'bg-[#2A2E39] text-[#787B86] hover:text-[#D1D4DC]'
                                    }`}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="flex-1 flex overflow-hidden">
                <div className="flex-1 flex flex-col min-w-0">
                    <div className="flex-1 relative">
                        <Chart timeframe={timeframe} symbol={symbol} showHeatmap={showHeatmap} />
                    </div>
                    <PredictionIndicator />
                </div>
                <CascadePanel symbol={symbol} />
                <LiquidationFeed symbol={symbol} />
            </div>
        </div>
    );
}

export default App;
