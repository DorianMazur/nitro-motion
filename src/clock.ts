import { easeOutCubic } from './easings.js';
import type {
  FrameScheduler,
  ProgressListener,
  SpringOptions,
  TimingOptions,
} from './types.js';

export function getDefaultScheduler(): FrameScheduler {
  const g = globalThis as unknown as {
    performance?: { now(): number };
    requestAnimationFrame?: (cb: (ts: number) => void) => number;
    cancelAnimationFrame?: (id: number) => void;
    setTimeout: (cb: () => void, ms: number) => unknown;
    clearTimeout: (id: unknown) => void;
  };

  const now = () => (g.performance ? g.performance.now() : Date.now());

  if (
    typeof g.requestAnimationFrame === 'function' &&
    typeof g.cancelAnimationFrame === 'function'
  ) {
    const raf = g.requestAnimationFrame.bind(g);
    const caf = g.cancelAnimationFrame.bind(g);
    return {
      now,
      requestFrame: (cb) => raf(cb),
      cancelFrame: (id) => caf(id),
    };
  }

  return {
    now,
    requestFrame: (cb) => Number(g.setTimeout(() => cb(now()), 16)),
    cancelFrame: (id) => g.clearTimeout(id),
  };
}

/**
 * Synchronous main-thread animation clock (`requestAnimationFrame` driven).
 * Designed for NitroUI where Hermes runs directly on the UI thread, enabling
 * interruptible timing/spring motion and manual gesture scrubbing with zero
 * bridge overhead.
 */
export class ProgressClock {
  private value: number;
  private currentVelocity = 0;
  private generation = 0;
  private activeHandle: number | null = null;
  private pendingComplete: ((finished: boolean) => void) | null = null;
  private readonly listeners = new Set<ProgressListener>();
  readonly scheduler: FrameScheduler;

  constructor(initialValue = 0, scheduler?: FrameScheduler) {
    this.value = initialValue;
    this.scheduler = scheduler ?? getDefaultScheduler();
  }

  get progress(): number {
    return this.value;
  }

  get velocity(): number {
    return this.currentVelocity;
  }

  get isRunning(): boolean {
    return this.activeHandle !== null;
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setProgress(nextValue: number): void {
    this.stop();
    this.currentVelocity = 0;
    this.emit(nextValue);
  }

  stop(): void {
    ++this.generation;
    if (this.activeHandle !== null) {
      this.scheduler.cancelFrame(this.activeHandle);
      this.activeHandle = null;
    }
    const cancel = this.pendingComplete;
    this.pendingComplete = null;
    cancel?.(false);
  }

  animateTo(
    target: number,
    options: TimingOptions = {},
    onComplete?: (finished: boolean) => void
  ): void {
    this.stop();
    const durationMs = options.durationMs ?? 320;
    const easing = options.easing ?? easeOutCubic;
    const delayMs = Math.max(0, options.delayMs ?? 0);
    const repeatCount = Math.max(0, options.repeatCount ?? 0);
    const autoreverse = options.autoreverse ?? false;
    const initialStart = this.value;

    if (
      delayMs === 0 &&
      repeatCount === 0 &&
      (durationMs <= 0 || Math.abs(target - initialStart) === 0)
    ) {
      this.currentVelocity = 0;
      this.emit(target);
      onComplete?.(true);
      return;
    }

    const totalCycles = Number.isFinite(repeatCount) ? Math.floor(repeatCount) + 1 : Infinity;
    const originTime = this.scheduler.now();
    const generation = this.generation;
    let lastTimestamp = originTime;
    let lastValue = this.value;
    let started = delayMs === 0;
    let cycleStartTime = originTime + delayMs;

    this.pendingComplete = onComplete ?? null;

    const finish = (finalValue: number) => {
      this.activeHandle = null;
      this.currentVelocity = 0;
      const done = this.pendingComplete;
      this.pendingComplete = null;
      this.emit(finalValue);
      if (generation === this.generation) {
        done?.(true);
      }
    };

    const step = (timestamp: number) => {
      if (generation !== this.generation) return;

      if (!started) {
        if (timestamp < cycleStartTime) {
          lastTimestamp = timestamp;
          this.activeHandle = this.scheduler.requestFrame(step);
          return;
        }
        started = true;
        if (durationMs <= 0) {
          const finalValue =
            autoreverse && Number.isFinite(totalCycles) && totalCycles % 2 === 0
              ? initialStart
              : target;
          finish(finalValue);
          return;
        }
      }

      const elapsed = Math.max(0, timestamp - cycleStartTime);
      const totalDuration =
        Number.isFinite(totalCycles) ? durationMs * totalCycles : Infinity;

      if (elapsed >= totalDuration) {
        const finalValue =
          autoreverse && totalCycles % 2 === 0 ? initialStart : target;
        finish(finalValue);
        return;
      }

      const cycleIndex = Math.floor(elapsed / durationMs);
      const cycleElapsed = elapsed - cycleIndex * durationMs;
      const rawT = Math.min(1, cycleElapsed / durationMs);
      const eased = easing(rawT);
      const reversed = autoreverse && cycleIndex % 2 === 1;
      const from = reversed ? target : initialStart;
      const to = reversed ? initialStart : target;
      const next = from + (to - from) * eased;

      const dtSec = (timestamp - lastTimestamp) / 1000;
      if (dtSec > 0) {
        this.currentVelocity = (next - lastValue) / dtSec;
      }
      lastTimestamp = timestamp;
      lastValue = next;

      this.emit(next);
      if (generation !== this.generation) return;
      this.activeHandle = this.scheduler.requestFrame(step);
    };

    this.activeHandle = this.scheduler.requestFrame(step);
  }

  animateSpringTo(
    target: number,
    options: SpringOptions = {},
    onComplete?: (finished: boolean) => void
  ): void {
    this.stop();
    const stiffness = options.stiffness ?? 260;
    const damping = options.damping ?? 28;
    const mass = Math.max(0.0001, options.mass ?? 1);
    const restDisplacement = options.restDisplacementThreshold ?? 0.001;
    const restSpeed = options.restSpeedThreshold ?? 0.001;
    const delayMs = Math.max(0, options.delayMs ?? 0);

    if (options.initialVelocity !== undefined) {
      this.currentVelocity = options.initialVelocity;
    }

    if (
      delayMs === 0 &&
      Math.abs(target - this.value) <= restDisplacement &&
      Math.abs(this.currentVelocity) <= restSpeed
    ) {
      this.currentVelocity = 0;
      this.emit(target);
      onComplete?.(true);
      return;
    }

    const originTime = this.scheduler.now();
    const startAt = originTime + delayMs;
    let started = delayMs === 0;
    let lastTime = originTime;
    const generation = this.generation;

    this.pendingComplete = onComplete ?? null;

    const step = (timestamp: number) => {
      if (generation !== this.generation) return;

      if (!started) {
        if (timestamp < startAt) {
          lastTime = timestamp;
          this.activeHandle = this.scheduler.requestFrame(step);
          return;
        }
        started = true;
        lastTime = startAt;
      }

      // Cap dt at 32ms to keep integration stable across dropped frames.
      const dt = Math.min(0.032, Math.max(0.001, (timestamp - lastTime) / 1000));
      lastTime = timestamp;

      const displacement = this.value - target;
      const springForce = -stiffness * displacement;
      const dampingForce = -damping * this.currentVelocity;
      const acceleration = (springForce + dampingForce) / mass;

      this.currentVelocity += acceleration * dt;
      const next = this.value + this.currentVelocity * dt;

      if (
        Math.abs(target - next) <= restDisplacement &&
        Math.abs(this.currentVelocity) <= restSpeed
      ) {
        this.activeHandle = null;
        this.currentVelocity = 0;
        const done = this.pendingComplete;
        this.pendingComplete = null;
        this.emit(target);
        if (generation === this.generation) {
          done?.(true);
        }
        return;
      }

      this.emit(next);
      if (generation !== this.generation) return;
      this.activeHandle = this.scheduler.requestFrame(step);
    };

    this.activeHandle = this.scheduler.requestFrame(step);
  }

  private emit(nextValue: number): void {
    this.value = nextValue;
    for (const listener of this.listeners) {
      listener(nextValue);
    }
  }
}

export { easeOutCubic };
export type { FrameScheduler, ProgressListener, SpringOptions, TimingOptions };
