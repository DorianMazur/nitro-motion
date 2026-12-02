import { getDefaultScheduler, ProgressClock } from './clock.js';
import { createPlaybackControls, MotionValue } from './motionValue.js';
import type {
  AnimationPlaybackControls,
  FrameScheduler,
  MotionTransition,
} from './types.js';

export type AnimationFactory = () => AnimationPlaybackControls;

/**
 * Animates a `MotionValue<number>` or `ProgressClock` to `to` using a spring or timing transition.
 */
export function animate(
  target: MotionValue<number> | ProgressClock,
  to: number,
  transition?: MotionTransition
): AnimationPlaybackControls {
  if (target instanceof MotionValue) {
    return target.animate(to, transition);
  }

  let active = true;
  let resolveFinished!: (finished: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    resolveFinished = resolve;
  });

  const onComplete = (completed: boolean) => {
    active = false;
    resolveFinished(completed);
  };

  if (!transition) {
    target.animateSpringTo(to, {}, onComplete);
  } else if ('spring' in transition) {
    target.animateSpringTo(to, transition.spring, onComplete);
  } else if ('timing' in transition) {
    target.animateTo(to, transition.timing, onComplete);
  } else if (transition.type === 'timing') {
    target.animateTo(to, transition, onComplete);
  } else {
    target.animateSpringTo(to, transition, onComplete);
  }

  return createPlaybackControls(
    finished,
    () => {
      if (active) {
        target.stop();
      }
    },
    () => active && target.isRunning
  );
}

/**
 * Runs animation factories one after another. Cancelling stops the active step
 * and prevents remaining steps from starting.
 */
export function sequence(steps: readonly AnimationFactory[]): AnimationPlaybackControls {
  let cancelled = false;
  let running = steps.length > 0;
  let current: AnimationPlaybackControls | null = null;
  let resolveFinished!: (finished: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    resolveFinished = resolve;
  });

  const runStep = (index: number) => {
    if (cancelled) {
      running = false;
      resolveFinished(false);
      return;
    }
    if (index >= steps.length) {
      running = false;
      resolveFinished(true);
      return;
    }
    const step = steps[index]!;
    current = step();
    current.finished.then((completed) => {
      current = null;
      if (cancelled || !completed) {
        running = false;
        resolveFinished(false);
        return;
      }
      runStep(index + 1);
    });
  };

  if (steps.length === 0) {
    resolveFinished(true);
  } else {
    runStep(0);
  }

  return createPlaybackControls(
    finished,
    () => {
      if (cancelled || !running) return;
      cancelled = true;
      running = false;
      current?.stop();
      current = null;
      resolveFinished(false);
    },
    () => running
  );
}

/**
 * Runs multiple animations simultaneously and resolves `true` only if all finish uninterrupted.
 */
export function parallel(
  animations: readonly (AnimationPlaybackControls | AnimationFactory)[]
): AnimationPlaybackControls {
  if (animations.length === 0) {
    return createPlaybackControls(Promise.resolve(true), () => {}, () => false);
  }

  const controls = animations.map((item) =>
    typeof item === 'function' ? item() : item
  );
  let cancelled = false;
  let remaining = controls.length;
  let allCompleted = true;
  let resolveFinished!: (finished: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    resolveFinished = resolve;
  });

  for (const control of controls) {
    control.finished.then((completed) => {
      if (!completed) allCompleted = false;
      remaining -= 1;
      if (remaining === 0) {
        resolveFinished(!cancelled && allCompleted);
      }
    });
  }

  return createPlaybackControls(
    finished,
    () => {
      if (cancelled || remaining === 0) return;
      cancelled = true;
      for (const control of controls) {
        control.stop();
      }
    },
    () => !cancelled && remaining > 0
  );
}

/**
 * Launches animation factories staggered by `delayMs` intervals using the provided
 * (or default) `FrameScheduler`.
 */
export function stagger(
  delayMs: number,
  steps: readonly AnimationFactory[],
  scheduler: FrameScheduler = getDefaultScheduler()
): AnimationPlaybackControls {
  if (steps.length === 0) {
    return createPlaybackControls(Promise.resolve(true), () => {}, () => false);
  }

  const interval = Math.max(0, delayMs);
  let cancelled = false;
  let startedCount = 0;
  let completedCount = 0;
  let allCompleted = true;
  let rafHandle: number | null = null;
  const activeControls: AnimationPlaybackControls[] = [];

  let resolveFinished!: (finished: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    resolveFinished = resolve;
  });

  const launch = (index: number) => {
    const control = steps[index]!();
    activeControls.push(control);
    control.finished.then((completed) => {
      if (!completed) allCompleted = false;
      completedCount += 1;
      if (completedCount === steps.length && !cancelled) {
        resolveFinished(allCompleted);
      }
    });
  };

  if (interval === 0) {
    for (let i = 0; i < steps.length; i += 1) {
      launch(i);
    }
    startedCount = steps.length;
  } else {
    const startTime = scheduler.now();
    // Launch index 0 immediately on start.
    launch(0);
    startedCount = 1;

    const tick = (timestamp: number) => {
      if (cancelled) return;
      const elapsed = Math.max(0, timestamp - startTime);
      while (startedCount < steps.length && elapsed >= startedCount * interval) {
        launch(startedCount);
        startedCount += 1;
      }
      if (startedCount < steps.length) {
        rafHandle = scheduler.requestFrame(tick);
      } else {
        rafHandle = null;
      }
    };

    if (startedCount < steps.length) {
      rafHandle = scheduler.requestFrame(tick);
    }
  }

  return createPlaybackControls(
    finished,
    () => {
      if (cancelled) return;
      cancelled = true;
      if (rafHandle !== null) {
        scheduler.cancelFrame(rafHandle);
        rafHandle = null;
      }
      for (const control of activeControls) {
        control.stop();
      }
      resolveFinished(false);
    },
    () => !cancelled && completedCount < steps.length
  );
}
