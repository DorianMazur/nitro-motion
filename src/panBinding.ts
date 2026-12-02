import type { RefObject } from 'react';
import { MotionValue } from './motionValue.js';
import type { NitroViewLike, SpringOptions } from './types.js';

export interface PanPoint {
  readonly x: number;
  readonly y: number;
}

export interface PanRecognizerLike<TView extends NitroViewLike = NitroViewLike> {
  readonly state: number;
  translation(inParent: TView): PanPoint;
  velocity(inParent: TView): PanPoint;
  onPan?: (recognizer: PanRecognizerLike<TView>, view: TView) => void;
  dispose?(): void;
}

export interface PanEndEvent {
  readonly x: number;
  readonly y: number;
  readonly translationX: number;
  readonly translationY: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly cancelled: boolean;
}

export interface PanMotionOptions<TView extends NitroViewLike = NitroViewLike> {
  x?: MotionValue<number>;
  y?: MotionValue<number>;
  /** Optional explicit coordinate-space view. Defaults to `view.parent ?? view`. */
  coordinateView?: RefObject<TView | null>;
  /** Optional spring target to settle toward on release, inheriting pan velocity. */
  snapTo?: { readonly x?: number; readonly y?: number };
  /** Spring config used when `snapTo` is set. */
  spring?: SpringOptions;
  /** Restrict dragging to a single axis if desired. */
  axis?: 'both' | 'x' | 'y';
  onStart?: () => void;
  onMove?: (event: {
    readonly x: number;
    readonly y: number;
    readonly translationX: number;
    readonly translationY: number;
  }) => void;
  onEnd?: (event: PanEndEvent) => void;
}

// Mirrors NitroUI's GestureRecognizerState enum values (Possible=0, Began=1, Changed=2, Ended=3, Cancelled=4, Failed=5).
const STATE_BEGAN = 1;
const STATE_CHANGED = 2;
const STATE_ENDED = 3;
const STATE_CANCELLED = 4;
const STATE_FAILED = 5;

/**
 * Wires any `PanGestureRecognizer`-compatible recognizer to `x`/`y` `MotionValue`s,
 * measuring translation and velocity in `view.parent ?? view` so moving the view
 * never shifts its own gesture coordinate space.
 */
export function bindPanRecognizer<TView extends NitroViewLike>(
  recognizer: PanRecognizerLike<TView>,
  getOptions: () => PanMotionOptions<TView>
): () => void {
  let startX = 0;
  let startY = 0;

  recognizer.onPan = (gesture, view) => {
    const opts = getOptions();
    const axis = opts.axis ?? 'both';
    const parent = (opts.coordinateView?.current ?? view.parent ?? view) as TView;
    const state = gesture.state;

    if (state === STATE_BEGAN) {
      opts.x?.stop();
      opts.y?.stop();
      startX = opts.x ? opts.x.get() : 0;
      startY = opts.y ? opts.y.get() : 0;
      opts.onStart?.();
      return;
    }

    if (state === STATE_CHANGED) {
      const t = gesture.translation(parent);
      const nextX = axis === 'y' ? startX : startX + t.x;
      const nextY = axis === 'x' ? startY : startY + t.y;
      if (axis !== 'y') opts.x?.set(nextX);
      if (axis !== 'x') opts.y?.set(nextY);
      opts.onMove?.({
        x: nextX,
        y: nextY,
        translationX: t.x,
        translationY: t.y,
      });
      return;
    }

    if (state === STATE_ENDED || state === STATE_CANCELLED || state === STATE_FAILED) {
      const t = gesture.translation(parent);
      const v = gesture.velocity(parent);
      const currentX = opts.x ? opts.x.get() : startX + t.x;
      const currentY = opts.y ? opts.y.get() : startY + t.y;

      if (opts.snapTo) {
        if (opts.x && opts.snapTo.x !== undefined && axis !== 'y') {
          opts.x.animateSpringTo(opts.snapTo.x, {
            ...opts.spring,
            initialVelocity: v.x,
          });
        }
        if (opts.y && opts.snapTo.y !== undefined && axis !== 'x') {
          opts.y.animateSpringTo(opts.snapTo.y, {
            ...opts.spring,
            initialVelocity: v.y,
          });
        }
      }

      opts.onEnd?.({
        x: currentX,
        y: currentY,
        translationX: t.x,
        translationY: t.y,
        velocityX: v.x,
        velocityY: v.y,
        cancelled: state !== STATE_ENDED,
      });
    }
  };

  return () => {
    recognizer.onPan = undefined;
  };
}
