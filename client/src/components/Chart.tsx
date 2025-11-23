import React, { useEffect, useRef, useState } from 'react';
import { createChart, IChartApi, ISeriesApi, ColorType, Time, SeriesMarker } from 'lightweight-charts';
import { socketService, Timeframe } from '../services/socket';

interface ChartProps {
    timeframe: string;
    symbol: string;
    showHeatmap: boolean;
}

export const Chart: React.FC<ChartProps> = ({ timeframe, symbol, showHeatmap }) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
    const [markers, setMarkers] = useState<SeriesMarker<Time>[]>([]);

    useEffect(() => {
        if (!chartContainerRef.current) return;

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { type: ColorType.Solid, color: '#131722' },
                textColor: '#D1D4DC',
            },
            grid: {
                vertLines: { color: '#2B2B43' },
                horzLines: { color: '#2B2B43' },
            },
            width: chartContainerRef.current.clientWidth,
            height: chartContainerRef.current.clientHeight,
            timeScale: {
                timeVisible: true,
                secondsVisible: false,
            },
        });

        const candleSeries = chart.addCandlestickSeries({
            upColor: '#26a69a',
            downColor: '#ef5350',
            borderVisible: false,
            wickUpColor: '#26a69a',
            wickDownColor: '#ef5350',
        });

        const volumeSeries = chart.addHistogramSeries({
            color: '#26a69a',
            priceFormat: {
                type: 'volume',
            },
            priceScaleId: '', // Set as an overlay by setting a blank priceScaleId
        });

        volumeSeries.priceScale().applyOptions({
            scaleMargins: {
                top: 0.8, // Highest volume bar will be 80% down the chart
                bottom: 0,
            },
        });

        chartRef.current = chart;
        candleSeriesRef.current = candleSeries;
        volumeSeriesRef.current = volumeSeries;

        const handleResize = () => {
            if (chartContainerRef.current) {
                chart.applyOptions({ width: chartContainerRef.current.clientWidth, height: chartContainerRef.current.clientHeight });
            }
        };

        window.addEventListener('resize', handleResize);

        return () => {
            window.removeEventListener('resize', handleResize);
            chart.remove();
        };
    }, []);

    const handleResetView = () => {
        if (chartRef.current) {
            chartRef.current.timeScale().fitContent();
        }
    };

    // Fetch history when timeframe or symbol changes
    useEffect(() => {
        const fetchHistory = async () => {
            try {
                const response = await fetch(`http://localhost:3000/candles/${symbol.toLowerCase()}?tf=${timeframe}`);
                if (!response.ok) throw new Error('Failed to fetch history');
                const data = await response.json();

                if (candleSeriesRef.current && volumeSeriesRef.current) {
                    // Filter out invalid data and ensure all values are valid numbers
                    const validData = data.filter((c: any) =>
                        c &&
                        typeof c.time === 'number' &&
                        typeof c.open === 'number' &&
                        typeof c.high === 'number' &&
                        typeof c.low === 'number' &&
                        typeof c.close === 'number' &&
                        typeof c.volume === 'number' &&
                        c.volume !== null &&
                        !isNaN(c.volume)
                    );

                    const candles = validData.map((c: any) => ({
                        time: c.time,
                        open: c.open,
                        high: c.high,
                        low: c.low,
                        close: c.close,
                    }));

                    const volumes = validData.map((c: any) => ({
                        time: c.time,
                        value: c.volume,
                        color: c.close >= c.open ? '#26a69a' : '#ef5350',
                    }));

                    candleSeriesRef.current.setData(candles);
                    volumeSeriesRef.current.setData(volumes);
                }
            } catch (err) {
                console.error(err);
            }
        };

        fetchHistory();
    }, [timeframe, symbol]);

    // Subscribe to live updates
    useEffect(() => {
        socketService.connect();

        // Subscribe to timeframe (optional, backend broadcasts all for now)
        socketService.subscribe(timeframe as Timeframe);

        const unsubscribe = socketService.onCandle((update) => {
            // Filter by symbol and timeframe
            if (update.symbol.toLowerCase() !== symbol.toLowerCase() || update.timeframe !== timeframe) return;

            if (candleSeriesRef.current && volumeSeriesRef.current) {
                const { candle } = update;

                // Comprehensive validation for ALL candle fields
                if (!candle ||
                    typeof candle.time !== 'number' ||
                    typeof candle.open !== 'number' ||
                    typeof candle.high !== 'number' ||
                    typeof candle.low !== 'number' ||
                    typeof candle.close !== 'number' ||
                    typeof candle.volume !== 'number' ||
                    candle.time === null ||
                    candle.open === null ||
                    candle.high === null ||
                    candle.low === null ||
                    candle.close === null ||
                    candle.volume === null ||
                    isNaN(candle.time) ||
                    isNaN(candle.open) ||
                    isNaN(candle.high) ||
                    isNaN(candle.low) ||
                    isNaN(candle.close) ||
                    isNaN(candle.volume) ||
                    candle.volume <= 0 ||
                    !isFinite(candle.time) ||
                    !isFinite(candle.open) ||
                    !isFinite(candle.high) ||
                    !isFinite(candle.low) ||
                    !isFinite(candle.close) ||
                    !isFinite(candle.volume)) {
                    // Silently skip invalid data (like TradingView)
                    return;
                }

                try {
                    // Update candlestick first
                    candleSeriesRef.current.update({
                        time: candle.time as Time,
                        open: candle.open,
                        high: candle.high,
                        low: candle.low,
                        close: candle.close,
                    });

                    // Then update volume
                    volumeSeriesRef.current.update({
                        time: candle.time as Time,
                        value: candle.volume,
                        color: candle.close >= candle.open ? '#26a69a' : '#ef5350',
                    });
                } catch (error) {
                    // Silently handle errors (like TradingView)
                    // Chart continues to work with valid data
                }
            }
        });

        return () => {
            unsubscribe();
        };
    }, [timeframe, symbol]);

    // Subscribe to liquidation levels and render heatmap
    useEffect(() => {
        if (!showHeatmap || !candleSeriesRef.current) return;

        const priceLines: any[] = [];

        const unsubscribe = socketService.onLiquidationLevels((data) => {
            // Filter by symbol
            if (data.symbol.toLowerCase() !== symbol.toLowerCase()) return;

            // Remove old price lines
            priceLines.forEach(line => {
                try {
                    candleSeriesRef.current?.removePriceLine(line);
                } catch (e) {
                    // Ignore errors if line already removed
                }
            });
            priceLines.length = 0;

            // Sort by intensity and take top 20
            const topLevels = data.levels
                .sort((a, b) => b.intensity - a.intensity)
                .slice(0, 20);

            // Add new price lines for each liquidation level
            topLevels.forEach(level => {
                if (!candleSeriesRef.current) return;

                const isLong = level.side === 'long';
                const baseColor = isLong ? '38, 166, 154' : '239, 83, 80'; // Green for long, red for short
                // Increase base opacity for better visibility
                const opacity = Math.max(0.4, Math.min(level.intensity, 0.9));

                const priceLine = candleSeriesRef.current.createPriceLine({
                    price: level.price,
                    color: `rgba(${baseColor}, ${opacity})`,
                    lineWidth: level.intensity > 0.5 ? 2 : 1, // Thicker lines for high intensity
                    lineStyle: level.leverage === 0 ? 0 : 2, // Solid for clusters (leverage 0), dashed for others
                    axisLabelVisible: true,
                    title: level.leverage > 0 ? `${level.leverage}x ${isLong ? 'L' : 'S'}` : 'HVN',
                });

                priceLines.push(priceLine);
            });
        });

        return () => {
            unsubscribe();
            // Clean up price lines
            priceLines.forEach(line => {
                try {
                    candleSeriesRef.current?.removePriceLine(line);
                } catch (e) {
                    // Ignore
                }
            });
        };
    }, [showHeatmap, symbol]);

    // Subscribe to trade signals (Reversals)
    useEffect(() => {
        const unsubscribe = socketService.onTradeSignal((signal) => {
            if (signal.symbol.toLowerCase() !== symbol.toLowerCase()) return;
            if (!candleSeriesRef.current) return;

            // Create marker
            const time = Math.floor(signal.timestamp / 1000) as Time;
            const isLong = signal.side === 'LONG';

            const newMarker: SeriesMarker<Time> = {
                time: time,
                position: isLong ? 'belowBar' : 'aboveBar',
                color: isLong ? '#00E676' : '#FF5252',
                shape: isLong ? 'arrowUp' : 'arrowDown',
                text: isLong ? 'BUY' : 'SELL',
                size: 2, // Larger size
            };

            setMarkers(prev => {
                const updated = [...prev, newMarker];
                // Keep last 50 markers
                if (updated.length > 50) return updated.slice(-50);
                return updated;
            });
        });

        return () => unsubscribe();
    }, [symbol]);

    // Update markers on chart
    useEffect(() => {
        if (candleSeriesRef.current) {
            candleSeriesRef.current.setMarkers(markers);
        }
    }, [markers]);

    return (
        <div className="relative w-full h-full">
            <div ref={chartContainerRef} className="w-full h-full" />

            {/* Reset View Button */}
            <button
                onClick={handleResetView}
                className="absolute bottom-4 right-16 z-10 bg-[#2A2E39] hover:bg-[#363A45] text-[#D1D4DC] p-1.5 rounded shadow-lg border border-[#2B2B43] transition-colors opacity-50 hover:opacity-100"
                title="Reset Chart View"
            >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                    <path d="M3 3v5h5" />
                </svg>
            </button>
        </div>
    );
};
