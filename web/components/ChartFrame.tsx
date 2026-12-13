'use client';

import { useState } from 'react';

export interface ChartPoint {
  /** Position inside the chart, 0 to 100. */
  x: number;
  y: number;
  when: string;
  value: string;
}

/** Wraps a server-drawn SVG and adds a hover / touch cursor with a tooltip. */
export function ChartFrame({ points, children }: { points: ChartPoint[]; children: React.ReactNode }) {
  const [active, setActive] = useState<ChartPoint | null>(null);

  function move(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 100;
    let best = points[0];
    for (const p of points) if (best && Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    setActive(best ?? null);
  }

  return (
    <div className="chart-frame" onPointerMove={move} onPointerLeave={() => setActive(null)} onPointerCancel={() => setActive(null)}>
      {children}
      {active && (
        <>
          <span className="chart-cursor" style={{ left: `${active.x}%` }} />
          <span className="chart-point" style={{ left: `${active.x}%`, top: `${active.y}%` }} />
          <span className="chart-tip" style={{ '--x': `${active.x}%`, } as React.CSSProperties}>
            <strong>{active.value}</strong>
            <span>{active.when}</span>
          </span>
        </>
      )}
    </div>
  );
}
