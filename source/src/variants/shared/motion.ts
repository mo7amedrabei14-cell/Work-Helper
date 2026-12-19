import { useEffect, useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';

export const reduced = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts a figure up once. Tabular digits, no layout shift. */
export function useCountUp(value: number, duration = 0.9) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const format = (n: number) => new Intl.NumberFormat('en-US').format(n);

    if (reduced() || value === 0) {
      el.textContent = format(value);
      return;
    }

    const state = { n: 0 };
    const tween = gsap.to(state, {
      n: value,
      duration,
      ease: 'power3.out',
      onUpdate: () => {
        el.textContent = format(Math.round(state.n));
      },
    });
    return () => {
      tween.kill();
    };
  }, [value, duration]);

  return ref;
}

/**
 * Pointer-following 3D tilt. Writes --rx / --ry on the element so CSS owns the
 * transform and the depth (translateZ) stays in the stylesheet.
 */
export function useTilt<T extends HTMLElement>(max = 9) {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) return;

    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    let raf = 0;
    let idle = 0;

    const onMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };

    const loop = () => {
      curX += (targetX - curX) * 0.07;
      curY += (targetY - curY) * 0.07;
      el.style.setProperty('--ry', `${(curX * max).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${(-curY * max).toFixed(2)}deg`);
      idle = Math.abs(targetX - curX) + Math.abs(targetY - curY);
      raf = requestAnimationFrame(loop);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(loop);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [max]);

  return ref;
}

/** Pointer position in -1..1, smoothed, for shader uniforms. */
export function usePointerRef() {
  const ref = useRef({ x: 0, y: 0, tx: 0, ty: 0 });

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      ref.current.tx = (event.clientX / window.innerWidth - 0.5) * 2;
      ref.current.ty = (event.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  return ref;
}
