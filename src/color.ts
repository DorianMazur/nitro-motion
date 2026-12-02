import { clamp, lerp } from './interpolate.js';
import type { ColorInput } from './types.js';

/**
 * Parses a packed 32-bit `0xRRGGBBAA` integer or CSS hex string
 * (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`) into an unsigned `0xRRGGBBAA` integer.
 */
export function parseColor(input: ColorInput): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0 || input > 0xffffffff) {
      throw new RangeError(`Expected a finite 0xRRGGBBAA color integer, got ${input}.`);
    }
    return input >>> 0;
  }

  const trimmed = input.trim();
  if (!trimmed.startsWith('#')) {
    throw new RangeError(`Unsupported color string "${input}". Expected hex format (#rgb, #rgba, #rrggbb, or #rrggbbaa).`);
  }

  const hex = trimmed.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    const r = parseInt(hex[0]! + hex[0]!, 16);
    const g = parseInt(hex[1]! + hex[1]!, 16);
    const b = parseInt(hex[2]! + hex[2]!, 16);
    const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) : 0xff;
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) {
      throw new RangeError(`Invalid hex color "${input}".`);
    }
    return (((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
  }

  if (hex.length === 6 || hex.length === 8) {
    const parsed = parseInt(hex, 16);
    if (Number.isNaN(parsed)) {
      throw new RangeError(`Invalid hex color "${input}".`);
    }
    if (hex.length === 6) {
      return (((parsed << 8) | 0xff) >>> 0);
    }
    return parsed >>> 0;
  }

  throw new RangeError(`Invalid hex color "${input}".`);
}

/**
 * Formats a packed `0xRRGGBBAA` color integer as `#rrggbbaa`.
 */
export function formatColorHex(packed: number): string {
  return `#${(packed >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Linearly blends two colors (packed `0xRRGGBBAA` integers or hex strings),
 * returning a packed unsigned `0xRRGGBBAA` integer suitable for NitroUI's `view.setBackgroundColor()`.
 */
export function mixColor(a: ColorInput, b: ColorInput, t: number): number {
  const from = parseColor(a);
  const to = parseColor(b);
  const progress = clamp(t, 0, 1);
  let result = 0;
  for (const shift of [24, 16, 8, 0] as const) {
    const channel = Math.round(lerp((from >>> shift) & 0xff, (to >>> shift) & 0xff, progress));
    result = (result << 8) | clamp(channel, 0, 255);
  }
  return result >>> 0;
}

/**
 * Piecewise clamped RGBA color interpolation across ascending `inputRange` stops.
 * Returns a packed unsigned `0xRRGGBBAA` integer.
 */
export function interpolateColor(
  value: number,
  inputRange: readonly number[],
  outputRange: readonly ColorInput[]
): number {
  const length = inputRange.length;
  if (length < 2 || length !== outputRange.length) {
    throw new RangeError(
      'interpolateColor requires inputRange and outputRange to have matching lengths >= 2.'
    );
  }

  if (value <= inputRange[0]!) {
    return parseColor(outputRange[0]!);
  }
  const lastIdx = length - 1;
  if (value >= inputRange[lastIdx]!) {
    return parseColor(outputRange[lastIdx]!);
  }

  for (let i = 1; i < length; i += 1) {
    const inEnd = inputRange[i]!;
    if (value <= inEnd) {
      const inStart = inputRange[i - 1]!;
      const span = inEnd - inStart;
      const t = span === 0 ? 1 : (value - inStart) / span;
      return mixColor(outputRange[i - 1]!, outputRange[i]!, t);
    }
  }

  return parseColor(outputRange[lastIdx]!);
}
