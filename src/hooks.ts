import { useEffect, useLayoutEffect, useRef } from 'react';
import { ProgressClock } from './clock.js';
import { interpolate } from './interpolate.js';
import { MotionValue } from './motionValue.js';
import type {
  FrameScheduler,
  InterpolateOptions,
  SpringOptions,
  ValueListener,
} from './types.js';

/**
 * Creates a stable `MotionValue` that persists for the lifetime of the component
 * and stops running animations on unmount.
 */
export function useMotionValue<T = number>(
  initialValue: T,
  scheduler?: FrameScheduler
): MotionValue<T> {
  const ref = useRef<MotionValue<T> | null>(null);
  if (ref.current === null) {
    ref.current = new MotionValue<T>(initialValue, scheduler);
  }
  useEffect(() => {
    const value = ref.current;
    return () => {
      value?.stop();
    };
  }, []);
  return ref.current;
}

/**
 * Creates a `MotionValue<number>` that smoothly springs toward either another
 * `MotionValue<number>` or a reactive number prop without per-frame React re-renders.
 */
export function useSpring(
  source: MotionValue<number> | number,
  options: SpringOptions = {},
  scheduler?: FrameScheduler
): MotionValue<number> {
  const initial = typeof source === 'number' ? source : source.get();
  const value = useMotionValue<number>(initial, scheduler);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useLayoutEffect(() => {
    if (typeof source === 'number') {
      if (value.get() !== source || value.isRunning) {
        value.animateSpringTo(source, optionsRef.current);
      }
      return;
    }

    const follow = (target: number) => {
      value.animateSpringTo(target, optionsRef.current);
    };
    const current = source.get();
    if (value.get() !== current) {
      follow(current);
    }
    return source.subscribe(follow);
  }, [source, value]);

  return value;
}

export function useTransform(
  source: MotionValue<number>,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options?: InterpolateOptions
): MotionValue<number>;
export function useTransform<TInput, TOutput>(
  source: MotionValue<TInput>,
  transform: (value: TInput) => TOutput
): MotionValue<TOutput>;
export function useTransform<TInput, TOutput>(
  source: MotionValue<TInput>,
  inputOrTransform: readonly number[] | ((value: TInput) => TOutput),
  outputRange?: readonly number[],
  options?: InterpolateOptions
): MotionValue<TOutput> {
  const computeRef = useRef<(v: TInput) => TOutput>(null as unknown as (v: TInput) => TOutput);

  if (typeof inputOrTransform === 'function') {
    computeRef.current = inputOrTransform;
  } else {
    const input = inputOrTransform;
    const output = outputRange!;
    const opts = options;
    computeRef.current = (v: TInput) =>
      interpolate(v as unknown as number, input, output, opts) as unknown as TOutput;
  }

  const derived = useMotionValue<TOutput>(computeRef.current(source.get()));

  useLayoutEffect(() => {
    const update = (next: TInput) => {
      derived.set(computeRef.current(next));
    };
    update(source.get());
    return source.subscribe(update);
  }, [source, derived]);

  return derived;
}

/**
 * Subscribes to `MotionValue` updates without tearing down on inline callback changes.
 */
export function useMotionValueEvent<T>(
  value: MotionValue<T>,
  event: 'change',
  callback: ValueListener<T>
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useLayoutEffect(() => {
    if (event !== 'change') return;
    return value.subscribe((next) => callbackRef.current(next));
  }, [value, event]);
}

/**
 * Drop-in hook for imperatively driving NitroUI views from a `ProgressClock`
 * or `MotionValue<number>`. Invokes `effect` immediately with the current value
 * and on every subsequent tick without React re-renders.
 */
export function useProgressEffect(
  clock: ProgressClock | MotionValue<number>,
  effect: (progress: number) => void
): void {
  useLayoutEffect(() => {
    if (clock instanceof MotionValue) {
      effect(clock.get());
      return clock.subscribe(effect);
    }
    effect(clock.progress);
    return clock.subscribe(effect);
  }, [clock, effect]);
}
