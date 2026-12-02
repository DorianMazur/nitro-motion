import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { forwardRef, useImperativeHandle } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ProgressClock, linear, motionValue } from '../dist/index.js';
import { AnimatePresence } from '../dist/AnimatePresence.js';
import {
  useMotionValue,
  useMotionValueEvent,
  useProgressEffect,
  useSpring,
  useTransform,
} from '../dist/hooks.js';
import { createMotionComponent } from '../dist/createMotionComponent.js';
import { bindPanRecognizer } from '../dist/panBinding.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function createManualScheduler() {
  let nowMs = 0;
  let nextHandle = 1;
  const callbacks = new Map();

  return {
    scheduler: {
      now: () => nowMs,
      requestFrame(cb) {
        const handle = nextHandle++;
        callbacks.set(handle, cb);
        return handle;
      },
      cancelFrame(handle) {
        callbacks.delete(handle);
      },
    },
    step(deltaMs) {
      nowMs += deltaMs;
      const pending = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of pending) {
        cb(nowMs);
      }
    },
    runUntilIdle(stepMs = 16, maxFrames = 400) {
      let frames = 0;
      while (callbacks.size > 0 && frames < maxFrames) {
        this.step(stepMs);
        frames += 1;
      }
      return frames;
    },
  };
}

function createMockViewHandle(parent = undefined) {
  const calls = [];
  const state = {
    parent,
    translation: [0, 0, 0],
    scale: [1, 1, 1],
    rotation: 0,
    opacity: 1,
    cornerRadius: 0,
    backgroundColor: undefined,
    calls,
    setTranslation(x, y, z) {
      this.translation = [x, y, z];
      calls.push(['setTranslation', x, y, z]);
    },
    setScale(x, y, z) {
      // Enforce Android's ViewState.setScale invariant to catch regressions in tests.
      if (!(z === 1 || (z === x && x === y))) {
        throw new Error(`Invalid Android scale (${x}, ${y}, ${z})`);
      }
      this.scale = [x, y, z];
      calls.push(['setScale', x, y, z]);
    },
    setRotation(deg) {
      this.rotation = deg;
      calls.push(['setRotation', deg]);
    },
    setBackgroundColor(color) {
      this.backgroundColor = color;
      calls.push(['setBackgroundColor', color]);
    },
  };
  return state;
}

function createMockBaseView(onRender) {
  const handles = [];
  const MockBaseView = forwardRef(function MockBaseView(props, ref) {
    onRender?.(props);
    const handleRef = React.useRef(null);
    if (!handleRef.current) {
      handleRef.current = createMockViewHandle();
      handles.push(handleRef.current);
    }
    useImperativeHandle(ref, () => handleRef.current, []);
    return React.createElement('mock-view', { gestureCount: props.gestureRecognizers?.length ?? 0 }, props.children);
  });
  return { MockBaseView, handles };
}

describe('React hooks: useMotionValue, useSpring, useTransform, useProgressEffect', () => {
  it('derives values and runs effects with zero per-frame React re-renders', () => {
    const manual = createManualScheduler();
    let renderCount = 0;
    const observed = [];
    const progressObserved = [];
    let exposed = null;

    function Harness() {
      renderCount += 1;
      const x = useMotionValue(0, manual.scheduler);
      const springX = useSpring(x, { stiffness: 300, damping: 30 }, manual.scheduler);
      const opacity = useTransform(x, [0, 100], [0, 1], { extrapolate: 'clamp' });
      const label = useTransform(opacity, (v) => `op:${v.toFixed(2)}`);
      const clock = React.useMemo(() => new ProgressClock(0, manual.scheduler), []);

      useMotionValueEvent(opacity, 'change', (v) => observed.push(v));
      useProgressEffect(clock, (p) => progressObserved.push(p));

      exposed = { x, springX, opacity, label, clock };
      return null;
    }

    let renderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Harness));
    });
    assert.equal(renderCount, 1);

    exposed.x.set(50);
    assert.equal(exposed.opacity.get(), 0.5);
    assert.equal(exposed.label.get(), 'op:0.50');
    assert.equal(renderCount, 1, 'MotionValue updates must not trigger React re-renders');

    manual.runUntilIdle(16, 300);
    assert.equal(exposed.springX.get(), 50);
    assert.equal(renderCount, 1);
    assert.ok(observed.includes(0.5));

    exposed.clock.setProgress(0.75);
    assert.deepEqual(progressObserved, [0, 0.75]);
    assert.equal(renderCount, 1);

    act(() => {
      renderer.unmount();
    });
  });
});

describe('MotionView (createMotionComponent)', () => {
  it('mutates native view directly from motionStyle and initial/animate with zero per-frame re-renders', async () => {
    const manual = createManualScheduler();
    let baseRenders = 0;
    const { MockBaseView, handles } = createMockBaseView(() => {
      baseRenders += 1;
    });

    let pressTrigger = null;
    let pressDisposed = false;
    const pressFactory = {
      create(onPressChange) {
        pressTrigger = onPressChange;
        return {
          gesture: { kind: 'mock-press' },
          dispose() {
            pressDisposed = true;
          },
        };
      },
    };

    const TestMotionView = createMotionComponent(MockBaseView, pressFactory);
    const x = motionValue(0, manual.scheduler);
    const userGesture = { kind: 'user-tap' };
    let renderer;

    act(() => {
      renderer = TestRenderer.create(
        React.createElement(TestMotionView, {
          initial: { opacity: 0, scaleX: 0.5, scaleY: 1, rotate: 0, cornerRadius: 4, backgroundColor: '#ff0000' },
          animate: { opacity: 1, scaleX: 1, scaleY: 1.5, rotate: 90, cornerRadius: 16, backgroundColor: '#0000ff' },
          whilePress: { scale: 0.9 },
          transition: { type: 'timing', durationMs: 100, easing: linear },
          motionStyle: { x },
          gestureRecognizers: [userGesture],
          scheduler: manual.scheduler,
        })
      );
    });

    const view = handles[0];
    assert.equal(baseRenders, 1);
    // Gestures should merge user gesture + whilePress gesture.
    assert.equal(renderer.toJSON().props.gestureCount, 2);

    // Step animation halfway: direct view mutations without React re-renders.
    manual.step(50);
    assert.equal(baseRenders, 1);
    assert.equal(view.opacity, 0.5);
    assert.deepEqual(view.scale, [0.75, 1.25, 1]);
    assert.equal(view.rotation, 45);
    assert.equal(view.cornerRadius, 10);
    assert.equal(view.backgroundColor, 0x800080ff);

    // Imperative motionStyle updates mutate view directly with zero re-renders.
    x.set(42);
    assert.deepEqual(view.translation, [42, 0, 0]);
    assert.equal(baseRenders, 1);

    manual.step(50);
    assert.equal(view.opacity, 1);
    assert.deepEqual(view.scale, [1, 1.5, 1]);
    assert.equal(view.rotation, 90);
    assert.equal(view.backgroundColor, 0x0000ffff);

    // Trigger whilePress and release.
    pressTrigger(true);
    manual.step(100);
    assert.deepEqual(view.scale, [0.9, 1.35, 1]);
    pressTrigger(false);
    manual.step(100);
    assert.deepEqual(view.scale, [1, 1.5, 1]);
    assert.equal(baseRenders, 1);

    act(() => {
      renderer.unmount();
    });
    assert.equal(pressDisposed, true);
  });
});

describe('AnimatePresence', () => {
  it('defers unmount until exit finishes and cancels exit if re-mounted mid-exit', async () => {
    const manual = createManualScheduler();
    const { MockBaseView, handles } = createMockBaseView();
    const TestMotionView = createMotionComponent(MockBaseView);

    let exitCompleteCount = 0;

    function Demo({ visible }) {
      return React.createElement(
        AnimatePresence,
        {
          onExitComplete: () => {
            exitCompleteCount += 1;
          },
        },
        visible
          ? React.createElement(TestMotionView, {
              key: 'card',
              initial: { opacity: 0 },
              animate: { opacity: 1 },
              exit: { opacity: 0 },
              transition: { type: 'timing', durationMs: 100, easing: linear },
              scheduler: manual.scheduler,
            })
          : null
      );
    }

    let renderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Demo, { visible: true }));
    });
    manual.step(100);
    assert.equal(handles[0].opacity, 1);

    // Trigger exit: child must remain mounted while animating out.
    act(() => {
      renderer.update(React.createElement(Demo, { visible: false }));
    });
    assert.ok(renderer.toJSON() !== null, 'exiting child must remain mounted');
    manual.step(50);
    assert.equal(handles[0].opacity, 0.5);
    assert.equal(exitCompleteCount, 0);

    // Re-enter mid-exit with the same key: must cancel removal and animate back to 1.
    act(() => {
      renderer.update(React.createElement(Demo, { visible: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    assert.equal(exitCompleteCount, 0);
    assert.ok(renderer.toJSON() !== null);

    manual.step(100);
    assert.equal(handles[0].opacity, 1);
    assert.equal(exitCompleteCount, 0);

    // Now exit all the way to completion.
    act(() => {
      renderer.update(React.createElement(Demo, { visible: false }));
    });
    manual.step(100);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    assert.equal(renderer.toJSON(), null, 'child unmounts after exit finishes');
    assert.equal(exitCompleteCount, 1);
  });
});

describe('bindPanRecognizer (usePanMotion core)', () => {
  it('measures translation/velocity in parent view and passes release velocity into spring settle', async () => {
    const manual = createManualScheduler();
    const x = motionValue(10, manual.scheduler);
    const y = motionValue(0, manual.scheduler);
    const parentView = createMockViewHandle();
    const childView = createMockViewHandle(parentView);

    const measuredParents = [];
    const recognizer = {
      state: 0,
      tx: 0,
      ty: 0,
      vx: 0,
      vy: 0,
      translation(inParent) {
        measuredParents.push(inParent);
        return { x: this.tx, y: this.ty };
      },
      velocity(inParent) {
        measuredParents.push(inParent);
        return { x: this.vx, y: this.vy };
      },
      onPan: undefined,
    };

    let endedEvent = null;
    const unbind = bindPanRecognizer(recognizer, () => ({
      x,
      y,
      snapTo: { x: 0, y: 0 },
      spring: { stiffness: 260, damping: 28 },
      onEnd: (e) => {
        endedEvent = e;
      },
    }));

    // Began
    recognizer.state = 1;
    recognizer.onPan(recognizer, childView);

    // Changed (+40, -15)
    recognizer.state = 2;
    recognizer.tx = 40;
    recognizer.ty = -15;
    recognizer.onPan(recognizer, childView);
    assert.equal(x.get(), 50);
    assert.equal(y.get(), -15);
    assert.equal(measuredParents[0], parentView, 'must measure translation in view.parent');

    // Ended with release velocity (600, -200)
    recognizer.state = 3;
    recognizer.vx = 600;
    recognizer.vy = -200;
    recognizer.onPan(recognizer, childView);
    assert.equal(endedEvent.velocityX, 600);
    assert.equal(endedEvent.cancelled, false);
    assert.equal(x.getVelocity(), 600, 'release velocity feeds directly into spring');

    manual.runUntilIdle(16, 400);
    assert.equal(x.get(), 0);
    assert.equal(y.get(), 0);
    unbind();
  });
});
