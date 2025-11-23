import React, { useEffect, useRef, useState } from 'react';
import { createChart, ColorType, IChartApi, ISeriesApi } from 'lightweight-charts';
import { socketService, PredictionSignal } from '../services/socket';

export const PredictionIndicator: React.FC = () => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const seriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const [lastSignal, setLastSignal] = useState<PredictionSignal | null>(null);

    useEffect(() => {
        if (!chartContainerRef.current) return;

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { type: ColorType.Solid, color: '#1E222D' },
                textColor: '#DDD',
            },
            grid: {
                vertLines: { color: '#2B2B43' },
                horzLines: { color: '#2B2B43' },
            },
            width: chartContainerRef.current.clientWidth,
            height: 150,
            timeScale: {
                timeVisible: true,
                secondsVisible: true,
            },
        });

        const series = chart.addLineSeries({
            color: '#2962FF',
            lineWidth: 2,
            priceScaleId: 'right',
        });

        // Add a zero line
        chart.addLineSeries({
            color: '#555',
            lineWidth: 1,
            lineStyle: 2, // Dashed
            priceScaleId: 'right',
            crosshairMarkerVisible: false,
            lastValueVisible: false,
            priceLineVisible: false,
        });
        // We can't easily add a constant line that extends infinitely, 
        // but we can just rely on the visual grid or add a point with every update.
        // Actually, lightweight charts doesn't have "horizontal line" annotation easily without plugins.
        // We'll just assume 0 is the middle.

        chartRef.current = chart;
        seriesRef.current = series;

        const handleResize = () => {
            if (chartContainerRef.current && chartRef.current) {
                chartRef.current.applyOptions({ width: chartContainerRef.current.clientWidth });
            }
        };

        window.addEventListener('resize', handleResize);

        // Subscribe to signals
        const unsubscribe = socketService.onPredictionSignal((signal) => {
            setLastSignal(signal);

            let value = 0;
            if (signal.direction === 'LONG') {
                value = signal.confidence;
            } else if (signal.direction === 'SHORT') {
                value = -signal.confidence;
            }

            const time = Math.floor(signal.timestamp / 1000) as any; // Cast to any to satisfy lightweight-charts Time type

            if (seriesRef.current) {
                seriesRef.current.update({
                    time: time,
                    value: value,
                });

                // Update zero line to keep it visible? 
                // Alternatively, we can just set the scale margins to ensure 0 is centered if possible.
            }
        });

        return () => {
            window.removeEventListener('resize', handleResize);
            unsubscribe();
            chart.remove();
        };
    }, []);

    return (
        <div className="flex flex-col w-full bg-[#1E222D] border-t border-gray-800">
            <div className="flex items-center justify-between px-4 py-2 border-b border-gray-800">
                <span className="text-sm font-medium text-gray-300">Market Prediction (1m)</span>
                {lastSignal && (
                    <div className="flex items-center gap-4 text-xs">
                        <span className={`${lastSignal.direction === 'LONG' ? 'text-green-500' :
                            lastSignal.direction === 'SHORT' ? 'text-red-500' : 'text-gray-400'
                            } font-bold`}>
                            {lastSignal.direction} ({lastSignal.confidence}%)
                        </span>
                        <span className="text-gray-400">
                            Risk: {lastSignal.riskLevel}
                        </span>
                        <span className="text-gray-500 italic truncate max-w-md">
                            {lastSignal.reasoning}
                        </span>
                    </div>
                )}
                {!lastSignal && (
                    <div className="flex items-center gap-4 text-xs text-gray-500 italic">
                        Waiting for signal...
                    </div>
                )}
            </div>
            <div ref={chartContainerRef} className="w-full h-[150px]" />
        </div>
    );
};
