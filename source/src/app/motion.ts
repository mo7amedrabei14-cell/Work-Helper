import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { isPreviewMode } from './runtime';

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const instant = () => prefersReducedMotion() || isPreviewMode();

/**
 * Staggers every .rise element inside the returned ref into place.
 * useLayoutEffect so the start state is applied before the first paint:
 * no flash, and if anything here ever fails the content is still visible,
 * because nothing in CSS hides it.
 */
export function useReveal<T extends HTMLElement = HTMLElement>(key: unknown) {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = root.querySelectorAll<HTMLElement>('.rise');
    if (!items.length) return;

    if (instant()) {
      gsap.set(items, { opacity: 1, y: 0 });
      return;
    }

    const tween = gsap.fromTo(
      items,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.8, ease: 'expo.out', stagger: 0.06, overwrite: true }
    );
    return () => {
      tween.kill();
    };
  }, [key]);

  return ref;
}

/** Counts a figure up once, keeping tabular digits steady. */
export function useCountUp(value: number) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const format = (n: number) => new Intl.NumberFormat('en-US').format(n);

    if (instant() || value === 0) {
      el.textContent = format(value);
      return;
    }

    const state = { n: 0 };
    const tween = gsap.to(state, {
      n: value,
      duration: 0.7,
      ease: 'power2.out',
      onUpdate: () => {
        el.textContent = format(Math.round(state.n));
      },
    });
    return () => {
      tween.kill();
    };
  }, [value]);

  return ref;
}
