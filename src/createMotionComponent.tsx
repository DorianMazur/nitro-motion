import React, {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentType,
  type Ref,
  type RefAttributes,
} from 'react';
import { mixColor, parseColor } from './color.js';
import { clamp } from './interpolate.js';
import { MotionValue } from './motionValue.js';
import { usePresenceContext } from './AnimatePresence.js';
import type {
  AnimationPlaybackControls,
  ColorInput,
  FrameScheduler,
  MotionTransition,
  NitroViewLike,
} from './types.js';

export interface MotionTarget {
  x?: number;
  y?: number;
  z?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotate?: number;
  opacity?: number;
  cornerRadius?: number;
  backgroundColor?: ColorInput;
}

export interface MotionStyle {
  x?: MotionValue<number>;
  y?: MotionValue<number>;
  z?: MotionValue<number>;
  scale?: MotionValue<number>;
  scaleX?: MotionValue<number>;
  scaleY?: MotionValue<number>;
  rotate?: MotionValue<number>;
  opacity?: MotionValue<number>;
  cornerRadius?: MotionValue<number>;
  backgroundColor?: MotionValue<ColorInput>;
}

export interface PressGestureFactory<TGesture = unknown> {
  create(onPressChange: (pressed: boolean) => void): {
    gesture: TGesture;
    dispose(): void;
  };
}

export interface MotionProps<TView extends NitroViewLike = NitroViewLike> {
  /** Initial animated state on mount. Pass `false` to skip initial animation. */
  initial?: MotionTarget | false;
  /** Target state to animate toward while mounted and present. */
  animate?: MotionTarget;
  /** Target state to animate toward when exiting inside `<AnimatePresence>`. */
  exit?: MotionTarget;
  /** Target state overlaid while pressed (attaches a NitroUI long-press recognizer only when provided). */
  whilePress?: MotionTarget;
  /** Default spring or timing transition for declarative animations. */
  transition?: MotionTransition;
  /** Direct `MotionValue` bindings mutated synchronously on the native view with zero React re-renders. */
  motionStyle?: MotionStyle;
  /** Optional custom `FrameScheduler` (useful for deterministic tests). */
  scheduler?: FrameScheduler;
  /** Callback fired when an `animate` or `exit` transition finishes. */
  onAnimationComplete?: (definition: 'animate' | 'exit', finished: boolean) => void;
  /** Optional ref to the underlying native view. */
  ref?: Ref<TView | null>;
}

type NumericProp =
  | 'x'
  | 'y'
  | 'z'
  | 'scale'
  | 'scaleX'
  | 'scaleY'
  | 'rotate'
  | 'opacity'
  | 'cornerRadius';

const NUMERIC_PROPS: readonly NumericProp[] = [
  'x',
  'y',
  'z',
  'scale',
  'scaleX',
  'scaleY',
  'rotate',
  'opacity',
  'cornerRadius',
];

const DEFAULT_VALUES: Record<NumericProp, number> = {
  x: 0,
  y: 0,
  z: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  rotate: 0,
  opacity: 1,
  cornerRadius: 0,
};

function targetsEqual(a: MotionTarget | undefined, b: MotionTarget | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  for (const key of NUMERIC_PROPS) {
    if (!Object.is(a[key], b[key])) return false;
  }
  return Object.is(a.backgroundColor, b.backgroundColor);
}

function assignRef<T>(ref: Ref<T> | undefined, value: T): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T }).current = value;
  }
}

interface ColorDriver {
  from: number;
  to: number;
  progress: MotionValue<number>;
  current: number;
  unsubscribe: () => void;
}

/**
 * Factory creating a declarative, zero-re-render motion component around any
 * NitroUI view component (or mock view in tests).
 */
export function createMotionComponent<
  TBaseProps extends { gestureRecognizers?: readonly TGesture[] },
  TView extends NitroViewLike = NitroViewLike,
  TGesture = unknown,
>(
  BaseComponent: ComponentType<TBaseProps & RefAttributes<TView>>,
  pressGestureFactory?: PressGestureFactory<TGesture>
) {
  type CombinedProps = Omit<TBaseProps, 'ref'> & MotionProps<TView>;

  const MotionComponent = forwardRef<TView, CombinedProps>(function MotionComponent(
    props,
    forwardedRef
  ) {
    const {
      initial,
      animate: animateTarget,
      exit: exitTarget,
      whilePress,
      transition,
      motionStyle,
      scheduler,
      onAnimationComplete,
      gestureRecognizers,
      ...rest
    } = props;

    const presence = usePresenceContext();
    const isPresent = presence ? presence.isPresent : true;
    const allowInitial = presence ? presence.initial : true;

    const viewRef = useRef<TView | null>(null);
    const valuesRef = useRef<Map<NumericProp, MotionValue<number>>>(new Map());
    const internalUnsubsRef = useRef<Array<() => void>>([]);
    const colorDriverRef = useRef<ColorDriver | null>(null);
    const activeControlsRef = useRef<AnimationPlaybackControls[]>([]);
    const isPressedRef = useRef(false);
    const mountedRef = useRef(false);
    const lastPresenceRef = useRef<boolean | null>(null);
    const lastAnimateTargetRef = useRef<MotionTarget | undefined>(undefined);

    const animateRef = useRef(animateTarget);
    animateRef.current = animateTarget;
    const whilePressRef = useRef(whilePress);
    whilePressRef.current = whilePress;
    const transitionRef = useRef(transition);
    transitionRef.current = transition;
    const motionStyleRef = useRef(motionStyle);
    motionStyleRef.current = motionStyle;
    const onCompleteRef = useRef(onAnimationComplete);
    onCompleteRef.current = onAnimationComplete;

    const applyToView = useCallback(() => {
      const view = viewRef.current;
      if (!view) return;

      const ms = motionStyleRef.current;
      const internal = valuesRef.current;

      const readNum = (key: NumericProp): number | undefined => {
        if (ms?.[key] !== undefined) return ms[key]!.get();
        const mv = internal.get(key);
        return mv !== undefined ? mv.get() : undefined;
      };

      const x = readNum('x');
      const y = readNum('y');
      const z = readNum('z');
      if (x !== undefined || y !== undefined || z !== undefined) {
        view.setTranslation?.(x ?? 0, y ?? 0, z ?? 0);
      }

      const scale = readNum('scale');
      const scaleX = readNum('scaleX');
      const scaleY = readNum('scaleY');
      if (scale !== undefined || scaleX !== undefined || scaleY !== undefined) {
        const sx = (scale ?? 1) * (scaleX ?? 1);
        const sy = (scale ?? 1) * (scaleY ?? 1);
        // Always pass z = 1 so Android's ViewState.setScale never throws on non-uniform scale.
        view.setScale?.(sx, sy, 1);
      }

      const rotate = readNum('rotate');
      if (rotate !== undefined) {
        view.setRotation?.(rotate);
      }

      const opacity = readNum('opacity');
      if (opacity !== undefined) {
        view.opacity = clamp(opacity, 0, 1);
      }

      const cornerRadius = readNum('cornerRadius');
      if (cornerRadius !== undefined) {
        view.cornerRadius = Math.max(0, cornerRadius);
      }

      if (ms?.backgroundColor !== undefined) {
        view.setBackgroundColor?.(parseColor(ms.backgroundColor.get()));
      } else if (colorDriverRef.current !== null) {
        view.setBackgroundColor?.(colorDriverRef.current.current);
      }
    }, []);

    const getOrCreateNumeric = useCallback(
      (key: NumericProp, seed?: number): MotionValue<number> => {
        let mv = valuesRef.current.get(key);
        if (!mv) {
          mv = new MotionValue<number>(seed ?? DEFAULT_VALUES[key], scheduler);
          valuesRef.current.set(key, mv);
          internalUnsubsRef.current.push(mv.subscribe(applyToView));
        }
        return mv;
      },
      [applyToView, scheduler]
    );

    const stopAll = useCallback(() => {
      const controls = activeControlsRef.current;
      activeControlsRef.current = [];
      for (const control of controls) {
        control.stop();
      }
    }, []);

    const runTarget = useCallback(
      (
        target: MotionTarget | undefined,
        definition: 'animate' | 'exit',
        onDone?: (finished: boolean) => void
      ) => {
        stopAll();
        if (!target) {
          onDone?.(true);
          return;
        }

        const nextControls: AnimationPlaybackControls[] = [];
        const activeTransition = transitionRef.current;

        for (const key of NUMERIC_PROPS) {
          const goal = target[key];
          if (goal === undefined) continue;
          const mv = getOrCreateNumeric(key);
          const control = mv.animate(goal, activeTransition);
          nextControls.push(control);
        }

        if (target.backgroundColor !== undefined) {
          const targetPacked = parseColor(target.backgroundColor);
          let driver = colorDriverRef.current;
          if (!driver) {
            const progress = new MotionValue<number>(1, scheduler);
            const unsubscribe = progress.subscribe((p) => {
              const d = colorDriverRef.current;
              if (!d) return;
              d.current = mixColor(d.from, d.to, p);
              applyToView();
            });
            driver = {
              from: targetPacked,
              to: targetPacked,
              progress,
              current: targetPacked,
              unsubscribe,
            };
            colorDriverRef.current = driver;
          } else {
            driver.from = driver.current;
            driver.to = targetPacked;
            driver.progress.set(0);
            const control = driver.progress.animate(1, activeTransition);
            nextControls.push(control);
          }
        }

        applyToView();

        if (nextControls.length === 0) {
          onCompleteRef.current?.(definition, true);
          onDone?.(true);
          return;
        }

        activeControlsRef.current = nextControls;
        Promise.all(nextControls.map((c) => c.finished)).then((results) => {
          const finished = results.every(Boolean);
          if (activeControlsRef.current === nextControls) {
            activeControlsRef.current = [];
          }
          onCompleteRef.current?.(definition, finished);
          onDone?.(finished);
        });
      },
      [applyToView, getOrCreateNumeric, scheduler, stopAll]
    );

    const applyTargetImmediate = useCallback(
      (target: MotionTarget) => {
        for (const key of NUMERIC_PROPS) {
          const val = target[key];
          if (val === undefined) continue;
          const mv = getOrCreateNumeric(key, val);
          mv.set(val);
        }
        if (target.backgroundColor !== undefined) {
          const packed = parseColor(target.backgroundColor);
          if (!colorDriverRef.current) {
            const progress = new MotionValue<number>(1, scheduler);
            const unsubscribe = progress.subscribe((p) => {
              const d = colorDriverRef.current;
              if (!d) return;
              d.current = mixColor(d.from, d.to, p);
              applyToView();
            });
            colorDriverRef.current = {
              from: packed,
              to: packed,
              progress,
              current: packed,
              unsubscribe,
            };
          } else {
            colorDriverRef.current.from = packed;
            colorDriverRef.current.to = packed;
            colorDriverRef.current.current = packed;
            colorDriverRef.current.progress.set(1);
          }
        }
        applyToView();
      },
      [applyToView, getOrCreateNumeric, scheduler]
    );

    const resolveActiveTarget = useCallback((): MotionTarget | undefined => {
      const base = animateRef.current;
      const press = whilePressRef.current;
      if (isPressedRef.current && press) {
        return { ...base, ...press };
      }
      if (!press) {
        return base;
      }
      const restored: MotionTarget = { ...base };
      for (const key of NUMERIC_PROPS) {
        if (press[key] !== undefined && restored[key] === undefined) {
          restored[key] = DEFAULT_VALUES[key];
        }
      }
      return restored;
    }, []);

    // Conditional whilePress recognizer: only allocated when whilePress prop is provided.
    const hasWhilePress = whilePress !== undefined && pressGestureFactory !== undefined;
    const pressHandle = useMemo(() => {
      if (!hasWhilePress || !pressGestureFactory) return null;
      return pressGestureFactory.create((pressed) => {
        if (isPressedRef.current === pressed) return;
        isPressedRef.current = pressed;
        runTarget(resolveActiveTarget(), 'animate');
      });
    }, [hasWhilePress, runTarget, resolveActiveTarget]);

    useLayoutEffect(() => {
      return () => {
        pressHandle?.dispose();
      };
    }, [pressHandle]);

    const mergedGestures = useMemo(() => {
      if (!pressHandle) return gestureRecognizers;
      if (!gestureRecognizers || gestureRecognizers.length === 0) {
        return [pressHandle.gesture];
      }
      return [...gestureRecognizers, pressHandle.gesture];
    }, [gestureRecognizers, pressHandle]);

    // Subscribe user-provided motionStyle values directly to view mutations.
    useLayoutEffect(() => {
      const unsubscribers: Array<() => void> = [];
      if (motionStyle) {
        for (const key of Object.keys(motionStyle) as Array<keyof MotionStyle>) {
          const mv = motionStyle[key];
          if (mv) {
            unsubscribers.push(mv.subscribe(applyToView));
          }
        }
      }
      applyToView();
      return () => {
        for (const unsub of unsubscribers) unsub();
      };
    }, [applyToView, motionStyle]);

    // Re-apply active motion values after any React commit so style updates don't clobber them.
    useLayoutEffect(() => {
      applyToView();
    });

    // Handle mount (`initial` -> `animate`), updates to `animate`, and `<AnimatePresence>` exit.
    useLayoutEffect(() => {
      const firstMount = !mountedRef.current;
      if (firstMount) {
        mountedRef.current = true;
        if (initial && allowInitial) {
          applyTargetImmediate(initial);
        }
      }

      const presenceChanged = lastPresenceRef.current !== isPresent;
      lastPresenceRef.current = isPresent;

      if (!isPresent) {
        if (!presenceChanged) return;
        if (!exitTarget) {
          presence?.safeToRemove();
          return;
        }
        runTarget(exitTarget, 'exit', (finished) => {
          if (finished) {
            presence?.safeToRemove();
          }
        });
        return;
      }

      const active = resolveActiveTarget();
      if (firstMount || presenceChanged || !targetsEqual(lastAnimateTargetRef.current, active)) {
        lastAnimateTargetRef.current = active ? { ...active } : undefined;
        if (active) {
          runTarget(active, 'animate');
        }
      }
    }, [
      isPresent,
      animateTarget,
      exitTarget,
      initial,
      allowInitial,
      presence,
      applyTargetImmediate,
      resolveActiveTarget,
      runTarget,
    ]);

    // Stop all animations & clean up internal subscriptions on unmount.
    useLayoutEffect(() => {
      return () => {
        stopAll();
        for (const unsub of internalUnsubsRef.current) unsub();
        internalUnsubsRef.current = [];
        for (const mv of valuesRef.current.values()) {
          mv.stop();
        }
        colorDriverRef.current?.unsubscribe();
        colorDriverRef.current?.progress.stop();
      };
    }, [stopAll]);

    const handleRef = useCallback(
      (instance: TView | null) => {
        viewRef.current = instance;
        assignRef(forwardedRef, instance);
        if (instance) {
          applyToView();
        }
      },
      [forwardedRef, applyToView]
    );

    const baseProps = {
      ...(rest as unknown as TBaseProps),
      ...(mergedGestures !== undefined ? { gestureRecognizers: mergedGestures } : {}),
      ref: handleRef,
    };

    return <BaseComponent {...baseProps} />;
  });

  MotionComponent.displayName = `Motion(${BaseComponent.displayName ?? BaseComponent.name ?? 'View'})`;
  return MotionComponent;
}
