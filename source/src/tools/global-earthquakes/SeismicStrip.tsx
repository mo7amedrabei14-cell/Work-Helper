import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { reduced } from '../../variants/shared/motion';

interface Props {
  rows: { magnitude: number | ''; depth: string | number }[];
}

const MAX_MAG = 9;

/**
 * Drawn from the file's own numbers: one bar per quake (height = magnitude),
 * a line through the same values, and the strongest quake marked with its depth.
 * An empty magnitude stays empty — nothing here is filled in.
 */
export default function SeismicStrip({ rows }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const values = rows.slice(0, 120).map((row) => (typeof row.magnitude === 'number' ? row.magnitude : 0));
  const peakIndex = values.reduce((best, value, index) => (value > (values[best] ?? 0) ? index : best), 0);
  const peak = rows[peakIndex];
  const width = 1000;
  const height = 120;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const y = (magnitude: number) => height - 8 - Math.min(magnitude / MAX_MAG, 1) * (height - 22);
  const points = values.map((magnitude, index) => `${(index * step).toFixed(1)},${y(magnitude).toFixed(1)}`);
  const line = points.length > 1 ? `M${points.join(' L')}` : '';
  const area = points.length > 1 ? `${line} L${width},${height} L0,${height} Z` : '';

  useLayoutEffect(() => {
    if (reduced() || !root.current) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power2.out' } });
      tl.fromTo('.seismo-bar', { scaleY: 0 }, { scaleY: 1, duration: 0.7, stagger: { each: 0.006 }, transformOrigin: 'bottom' })
        .fromTo('.seismo-line', { strokeDashoffset: 1000 }, { strokeDashoffset: 0, duration: 1.1, ease: 'power2.inOut' }, 0.1)
        .fromTo('.seismo-peak', { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2)' }, '-=0.25');
    }, root);
    return () => ctx.revert();
  }, []);

  if (values.length === 0) return null;

  return (
    <div className="seismo" ref={root}>
      <div className="seismo-head">
        <span className="seismo-k">قوة الزلازل في الملف</span>
        {typeof peak?.magnitude === 'number' && (
          <span className="seismo-peak-label">
            <i className="seismo-pulse" aria-hidden="true" />
            <span>أقوى زلزال</span>
            <b dir="ltr">M{peak.magnitude}</b>
            {peak.depth ? <span className="seismo-depth">عمق <b dir="ltr">{peak.depth}</b></span> : null}
          </span>
        )}
      </div>
      <div className="seismo-plot">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="seismo-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E1251B" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#E1251B" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#seismo-fill)" />
          {values.map((magnitude, index) => (
            <rect
              key={index}
              className="seismo-bar"
              x={index * step - Math.min(step * 0.32, 4)}
              width={Math.max(step * 0.64, 1.6)}
              y={y(magnitude)}
              height={height - y(magnitude)}
              rx={Math.min(step * 0.32, 2)}
              fill={index === peakIndex ? '#E1251B' : '#D8D8D8'}
            />
          ))}
          {line && (
            <path className="seismo-line" d={line} fill="none" stroke="#0A0A0A" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" pathLength={1000} />
          )}
          {points.length > 0 && (
            <circle className="seismo-peak" cx={peakIndex * step} cy={y(values[peakIndex] ?? 0)} r="4.5" fill="#E1251B" stroke="#FFFFFF" strokeWidth="2" />
          )}
        </svg>
      </div>
    </div>
  );
}
