import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';

const CHART_MAP = {
  line: Line,
  bar: Bar,
  doughnut: Doughnut,
};

/**
 * 精準響應式圖表外框：
 * 直接監聽容器實際寬度（ResizeObserver + window resize），主動以實際像素呼叫 chart.resize(w, h)，
 * 確保在電腦與手機（390px）之間來回縮放時，Canvas 永遠精準貼合卡片內寬、零溢出零裁切。
 */
export default function ResponsiveChart({ type = 'line', data, options, height = 210 }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const [boxWidth, setBoxWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) {
        setBoxWidth((prev) => (prev !== w ? w : prev));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    if (!boxWidth || !chartRef.current) return;
    const applyResize = () => {
      const chart = chartRef.current;
      if (!chart) return;
      chart.resize(boxWidth, height);
    };
    applyResize();
    const raf = requestAnimationFrame(applyResize);
    return () => cancelAnimationFrame(raf);
  }, [boxWidth, height, type]);

  const mergedOptions = useMemo(
    () => ({
      ...options,
      responsive: false,
      maintainAspectRatio: false,
    }),
    [options]
  );

  const ChartComponent = CHART_MAP[type] || Line;

  return (
    <div ref={containerRef} className="relative w-full overflow-hidden" style={{ height }}>
      {boxWidth > 0 && (
        <div style={{ width: `${boxWidth}px`, height: `${height}px` }}>
          <ChartComponent ref={chartRef} data={data} options={mergedOptions} />
        </div>
      )}
    </div>
  );
}
