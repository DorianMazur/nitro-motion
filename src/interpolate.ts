import type { ExtrapolateType, InterpolateOptions } from './types.js';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

function extrapolateValue(
  value: number,
  inStart: number,
  inEnd: number,
  outStart: number,
  outEnd: number,
  mode: ExtrapolateType,
  isLeft: boolean
): number {
  if (mode === 'identity') {
    return value;
  }
  if (mode === 'clamp') {
    return isLeft ? outStart : outEnd;
  }
  const span = inEnd - inStart;
  if (span === 0) {
    return isLeft ? outStart : outEnd;
  }
  return lerp(outStart, outEnd, (value - inStart) / span);
}

/**
 * Piecewise linear interpolation across ascending `inputRange` -> `outputRange` stops.
 */
export function interpolate(
  value: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {}
): number {
  const length = inputRange.length;
  if (length < 2 || length !== outputRange.length) {
    throw new RangeError(
      'interpolate requires inputRange and outputRange to have matching lengths >= 2.'
    );
  }

  const extrapolateLeft = options.extrapolateLeft ?? options.extrapolate ?? 'extend';
  const extrapolateRight = options.extrapolateRight ?? options.extrapolate ?? 'extend';

  const firstIn = inputRange[0]!;
  const secondIn = inputRange[1]!;
  const firstOut = outputRange[0]!;
  const secondOut = outputRange[1]!;

  if (value < firstIn) {
    return extrapolateValue(
      value,
      firstIn,
      secondIn,
      firstOut,
      secondOut,
      extrapolateLeft,
      true
    );
  }

  const lastIdx = length - 1;
  const lastIn = inputRange[lastIdx]!;
  const prevIn = inputRange[lastIdx - 1]!;
  const lastOut = outputRange[lastIdx]!;
  const prevOut = outputRange[lastIdx - 1]!;

  if (value > lastIn) {
    return extrapolateValue(
      value,
      prevIn,
      lastIn,
      prevOut,
      lastOut,
      extrapolateRight,
      false
    );
  }

  for (let i = 1; i < length; i += 1) {
    const inEnd = inputRange[i]!;
    if (value <= inEnd) {
      const inStart = inputRange[i - 1]!;
      const outStart = outputRange[i - 1]!;
      const outEnd = outputRange[i]!;
      const span = inEnd - inStart;
      if (span === 0) {
        return outEnd;
      }
      return lerp(outStart, outEnd, (value - inStart) / span);
    }
  }

  return lastOut;
}
