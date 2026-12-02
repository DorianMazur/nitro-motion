import { ProgressClock } from './clock.js';
import type {
  AnimationPlaybackControls,
  FrameScheduler,
  MotionTransition,
  SpringOptions,
  TimingOptions,
  ValueListener,
} from './types.js';

export function createPlaybackControls(
  finished: Promise<boolean>,
  stop: () => void,
  getIsRunning: () => boolean
): AnimationPlaybackControls {
  return {
    finished,
    get isRunning() {
      return getIsRunning();
    },
    stop,
    then(onfulfilled, onrejected) {
      return finished.then(onfulfilled, onrejected);
    },
  };
}

/**
 * Reactive, imperative animated value that notifies subscribers synchronously
 * on the UI thread without triggering React re-renders.
 */
export class MotionValue<T = number> {
  private value: T;
  private readonly clock: ProgressClock | null;
  private readonly listeners = new Set<ValueListener<T>>();

  constructor(initialValue: T, scheduler?: FrameScheduler) {
    this.value = initialValue;
    if (typeof initialValue === 'number') {
      this.clock = new ProgressClock(initialValue, scheduler);
      this.clock.subscribe((next) => {
        this.value = next as unknown as T;
        this.emit(this.value);
      });
    } else {
      this.clock = null;
    }
  }

  get(): T {
    return this.value;
  }

  set(nextValue: T): void {
    if (this.clock && typeof nextValue === 'number') {
      this.clock.setProgress(nextValue);
      return;
    }
    this.value = nextValue;
    this.emit(nextValue);
  }

  getVelocity(): number {
    return this.clock ? this.clock.velocity : 0;
  }

  get isRunning(): boolean {
    return this.clock ? this.clock.isRunning : false;
  }

  subscribe(listener: ValueListener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  stop(): void {
    this.clock?.stop();
  }

  animateTo(target: number, options: TimingOptions = {}): AnimationPlaybackControls {
    const clock = this.requireNumericClock();
    let active = true;
    let resolveFinished!: (finished: boolean) => void;
    const finished = new Promise<boolean>((resolve) => {
      resolveFinished = resolve;
    });

    clock.animateTo(target, options, (completed) => {
      active = false;
      resolveFinished(completed);
    });

    return createPlaybackControls(
      finished,
      () => {
        if (active) {
          clock.stop();
        }
      },
      () => active && clock.isRunning
    );
  }

  animateSpringTo(target: number, options: SpringOptions = {}): AnimationPlaybackControls {
    const clock = this.requireNumericClock();
    let active = true;
    let resolveFinished!: (finished: boolean) => void;
    const finished = new Promise<boolean>((resolve) => {
      resolveFinished = resolve;
    });

    clock.animateSpringTo(target, options, (completed) => {
      active = false;
      resolveFinished(completed);
    });

    return createPlaybackControls(
      finished,
      () => {
        if (active) {
          clock.stop();
        }
      },
      () => active && clock.isRunning
    );
  }

  animate(target: number, transition?: MotionTransition): AnimationPlaybackControls {
    if (!transition) {
      return this.animateSpringTo(target);
    }
    if ('spring' in transition) {
      return this.animateSpringTo(target, transition.spring);
    }
    if ('timing' in transition) {
      return this.animateTo(target, transition.timing);
    }
    if (transition.type === 'timing') {
      return this.animateTo(target, transition);
    }
    return this.animateSpringTo(target, transition);
  }

  private requireNumericClock(): ProgressClock {
    if (!this.clock) {
      throw new TypeError('Only numeric MotionValue instances support animateTo/animateSpringTo.');
    }
    return this.clock;
  }

  private emit(nextValue: T): void {
    for (const listener of this.listeners) {
      listener(nextValue);
    }
  }
}

export function motionValue<T = number>(
  initialValue: T,
  scheduler?: FrameScheduler
): MotionValue<T> {
  return new MotionValue<T>(initialValue, scheduler);
}
