export type EasingFunction = (t: number) => number;

export type ProgressListener = (progress: number) => void;

export type ValueListener<T> = (value: T) => void;

export interface FrameScheduler {
  now(): number;
  requestFrame(cb: (timestampMs: number) => void): number;
  cancelFrame(handle: number): void;
}

export interface TimingOptions {
  /** Duration in milliseconds per cycle. Defaults to 320. */
  durationMs?: number;
  /** Easing curve mapping [0, 1] -> [0, 1]. Defaults to easeOutCubic. */
  easing?: EasingFunction;
  /** Optional delay before starting, in milliseconds. Defaults to 0. */
  delayMs?: number;
  /** Additional times to repeat after the initial run (`Infinity` loops forever). Defaults to 0. */
  repeatCount?: number;
  /** When repeating, reverse direction on alternating cycles. Defaults to false. */
  autoreverse?: boolean;
}

export interface SpringOptions {
  /** Spring stiffness. Defaults to 260. */
  stiffness?: number;
  /** Spring damping. Defaults to 28. */
  damping?: number;
  /** Spring mass. Defaults to 1. */
  mass?: number;
  /** Initial velocity in value units per second. Defaults to preserving current velocity. */
  initialVelocity?: number;
  /** Rest displacement threshold. Defaults to 0.001. */
  restDisplacementThreshold?: number;
  /** Rest speed threshold. Defaults to 0.001. */
  restSpeedThreshold?: number;
  /** Optional delay before starting, in milliseconds. Defaults to 0. */
  delayMs?: number;
}

export type MotionTransition =
  | ({ type?: 'spring' } & SpringOptions)
  | ({ type: 'timing' } & TimingOptions)
  | { readonly spring: SpringOptions }
  | { readonly timing: TimingOptions };

export interface AnimationPlaybackControls extends PromiseLike<boolean> {
  readonly finished: Promise<boolean>;
  readonly isRunning: boolean;
  stop(): void;
}

export type ExtrapolateType = 'clamp' | 'extend' | 'identity';

export interface InterpolateOptions {
  extrapolate?: ExtrapolateType;
  extrapolateLeft?: ExtrapolateType;
  extrapolateRight?: ExtrapolateType;
}

export type ColorInput = number | string;

export interface ElementFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Structural subset of NitroUI's native `View` hybrid object.
 * Decouples view mutation logic so it works with real NitroUI views and mocks.
 */
export interface NitroViewLike {
  readonly parent?: NitroViewLike;
  opacity?: number;
  cornerRadius?: number;
  getFrameInWindow?(): ElementFrame;
  setHidden?(hidden: boolean): void;
  setFrame?(frame: ElementFrame): void;
  setTranslation?(x: number, y: number, z: number): void;
  setScale?(x: number, y: number, z: number): void;
  setRotation?(degrees: number): void;
  setBackgroundColor?(color?: number): void;
}
