import type { EasingFunction } from './types.js';

export function linear(t: number): number {
  return Math.min(1, Math.max(0, t));
}

export function easeOutCubic(t: number): number {
  const inv = 1 - Math.min(1, Math.max(0, t));
  return 1 - inv * inv * inv;
}

/**
 * Creates a CSS-compatible cubic-bezier easing function `cubicBezier(x1, y1, x2, y2)`.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new RangeError('cubicBezier x control points must be within [0, 1].');
  }
  if (x1 === y1 && x2 === y2) {
    return linear;
  }

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDerivativeX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;

    // Newton-Raphson refinement with bisection fallback.
    let u = t;
    for (let i = 0; i < 6; i += 1) {
      const dx = sampleX(u) - t;
      if (Math.abs(dx) < 1e-6) {
        return sampleY(u);
      }
      const slope = sampleDerivativeX(u);
      if (Math.abs(slope) < 1e-6) break;
      u -= dx / slope;
      if (u < 0 || u > 1) break;
    }

    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 12; i += 1) {
      const x = sampleX(u);
      if (Math.abs(x - t) < 1e-6) break;
      if (t > x) lo = u;
      else hi = u;
      u = (lo + hi) * 0.5;
    }

    return sampleY(u);
  };
}

export const easeIn: EasingFunction = cubicBezier(0.42, 0, 1, 1);
export const easeOut: EasingFunction = cubicBezier(0, 0, 0.58, 1);
export const easeInOut: EasingFunction = cubicBezier(0.42, 0, 0.58, 1);
