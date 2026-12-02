import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MotionValue,
  ProgressClock,
  animate,
  clamp,
  cubicBezier,
  easeIn,
  easeInOut,
  easeOut,
  easeOutCubic,
  formatColorHex,
  interpolate,
  interpolateColor,
  lerp,
  linear,
  mixColor,
  motionValue,
  parallel,
  parseColor,
  sequence,
  stagger,
} from '../dist/index.js';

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
    get now() {
      return nowMs;
    },
    get pendingCount() {
      return callbacks.size;
    },
    step(deltaMs) {
      nowMs += deltaMs;
      const pending = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of pending) {
        cb(nowMs);
      }
    },
    runUntilIdle(stepMs = 16, maxFrames = 500) {
      let frames = 0;
      while (callbacks.size > 0 && frames < maxFrames) {
        this.step(stepMs);
        frames += 1;
      }
      return frames;
    },
  };
}

describe('ProgressClock & MotionValue physics', () => {
  it('converges springs to rest, preserves velocity on mid-flight interruption, and clamps dt', async () => {
    const manual = createManualScheduler();
    const mv = motionValue(0, manual.scheduler);

    const first = mv.animateSpringTo(100, { stiffness: 260, damping: 28 });
    // Simulate a huge dropped frame (500ms) — dt clamping must keep integration finite & stable.
    manual.step(500);
    const afterDrop = mv.get();
    assert.ok(Number.isFinite(afterDrop) && afterDrop > 0 && afterDrop < 100);
    const velocityBeforeInterrupt = mv.getVelocity();
    assert.ok(velocityBeforeInterrupt > 0, 'should carry positive velocity mid-flight');

    // Retarget mid-flight back to 0 without overriding initialVelocity: velocity is preserved.
    const second = mv.animateSpringTo(0, { stiffness: 260, damping: 28 });
    assert.equal(await first, false);
    assert.equal(mv.getVelocity(), velocityBeforeInterrupt);

    // Next frame should briefly overshoot upward because positive velocity was preserved.
    manual.step(16);
    assert.ok(mv.get() > afterDrop || mv.getVelocity() < velocityBeforeInterrupt);

    manual.runUntilIdle(16, 400);
    assert.equal(await second, true);
    assert.equal(mv.get(), 0);
    assert.equal(mv.getVelocity(), 0);
    assert.equal(mv.isRunning, false);
  });

  it('supports timing easings, repeatCount, autoreverse, and early cancellation', async () => {
    const manual = createManualScheduler();
    const mv = new MotionValue(0, manual.scheduler);

    // 1 initial cycle + 1 autoreversed repeat = 0 -> 10 -> 0 over 200ms total.
    const seen = [];
    mv.subscribe((v) => seen.push(v));
    const anim = mv.animateTo(10, {
      durationMs: 100,
      easing: linear,
      repeatCount: 1,
      autoreverse: true,
    });

    manual.step(50);
    assert.equal(mv.get(), 5);
    manual.step(50);
    assert.equal(mv.get(), 10);
    manual.step(50);
    assert.equal(mv.get(), 5);
    manual.step(50);
    assert.equal(mv.get(), 0);
    assert.equal(await anim, true);
    assert.ok(seen.length >= 4);

    // Early cancellation resolves finished: false.
    const cancelled = mv.animateTo(100, { durationMs: 200, easing: easeOutCubic });
    manual.step(50);
    assert.equal(cancelled.isRunning, true);
    cancelled.stop();
    assert.equal(cancelled.isRunning, false);
    assert.equal(await cancelled, false);
    assert.ok(mv.get() > 0 && mv.get() < 100);
  });

  it('provides accurate cubic-bezier and standard easings', () => {
    const custom = cubicBezier(0.25, 0.1, 0.25, 1);
    for (const fn of [linear, easeIn, easeOut, easeInOut, easeOutCubic, custom]) {
      assert.equal(fn(0), 0);
      assert.equal(fn(1), 1);
      const mid = fn(0.5);
      assert.ok(mid > 0 && mid < 1);
    }
    assert.ok(easeIn(0.5) < 0.5);
    assert.ok(easeOut(0.5) > 0.5);
    assert.throws(() => cubicBezier(-0.1, 0, 0.5, 1), RangeError);
  });

  it('maintains drop-in ProgressClock compatibility for nitro-screen-choreography', () => {
    const manual = createManualScheduler();
    const clock = new ProgressClock(0, manual.scheduler);
    const seen = [];
    const unsubscribe = clock.subscribe((p) => seen.push(p));

    let completed = null;
    clock.animateTo(1, { durationMs: 200, easing: (t) => t }, (finished) => {
      completed = finished;
    });

    manual.step(100);
    assert.equal(clock.progress, 0.5);
    assert.equal(completed, null);

    manual.step(100);
    assert.equal(clock.progress, 1);
    assert.equal(completed, true);
    assert.ok(seen.length >= 2);

    // Scrubbing cancels running animations cleanly and reports finished = false.
    let springResult = null;
    clock.animateSpringTo(0, { stiffness: 300, damping: 30 }, (finished) => {
      springResult = finished;
    });
    manual.step(16);
    clock.setProgress(0.42);
    assert.equal(springResult, false);
    assert.equal(clock.isRunning, false);
    assert.equal(clock.progress, 0.42);
    unsubscribe();
  });
});

describe('interpolate & color helpers', () => {
  it('interpolates multi-stop ranges with clamp, extend, and identity extrapolation', () => {
    assert.equal(clamp(5, 0, 3), 3);
    assert.equal(lerp(10, 20, 0.25), 12.5);

    const input = [0, 50, 100];
    const output = [0, 10, 100];

    assert.equal(interpolate(25, input, output), 5);
    assert.equal(interpolate(75, input, output), 55);
    assert.equal(interpolate(-25, input, output, { extrapolate: 'clamp' }), 0);
    assert.equal(interpolate(150, input, output, { extrapolate: 'clamp' }), 100);
    assert.equal(interpolate(-25, input, output, { extrapolate: 'extend' }), -5);
    assert.equal(interpolate(150, input, output, { extrapolate: 'extend' }), 190);
    assert.equal(
      interpolate(-25, input, output, { extrapolateLeft: 'identity', extrapolateRight: 'clamp' }),
      -25
    );
  });

  it('parses, blends, and interpolates packed 0xRRGGBBAA and CSS hex colors', () => {
    assert.equal(parseColor('#f00'), 0xff0000ff);
    assert.equal(parseColor('#0f08'), 0x00ff0088);
    assert.equal(parseColor('#0000ff'), 0x0000ffff);
    assert.equal(parseColor('#11223344'), 0x11223344);
    assert.equal(parseColor(0x11223344), 0x11223344);
    assert.equal(formatColorHex(0x11223344), '#11223344');

    assert.equal(mixColor(0xff0000ff, 0x0000ffff, 0.5), 0x800080ff);
    assert.equal(mixColor('#ff0000', '#0000ff', 0), 0xff0000ff);
    assert.equal(mixColor('#ff0000', '#0000ff', 1), 0x0000ffff);

    const stops = [0, 0.5, 1];
    const colors = ['#ff0000', '#00ff00', 0x0000ff80];
    assert.equal(interpolateColor(-1, stops, colors), 0xff0000ff);
    assert.equal(interpolateColor(0.25, stops, colors), 0x808000ff);
    assert.equal(interpolateColor(0.5, stops, colors), 0x00ff00ff);
    assert.equal(interpolateColor(1, stops, colors), 0x0000ff80);
    assert.equal(interpolateColor(2, stops, colors), 0x0000ff80);
  });
});

describe('orchestration: animate, sequence, parallel, stagger', () => {
  it('runs sequence in order and aborts remaining steps on cancellation', async () => {
    const manual = createManualScheduler();
    const a = motionValue(0, manual.scheduler);
    const b = motionValue(0, manual.scheduler);
    const order = [];

    const seq = sequence([
      () => {
        order.push('a');
        return animate(a, 1, { type: 'timing', durationMs: 100, easing: linear });
      },
      () => {
        order.push('b');
        return animate(b, 1, { type: 'timing', durationMs: 100, easing: linear });
      },
    ]);

    assert.deepEqual(order, ['a']);
    manual.step(100);
    // Allow microtask continuation from first promise into second step.
    await Promise.resolve();
    assert.equal(a.get(), 1);
    assert.deepEqual(order, ['a', 'b']);

    manual.step(100);
    assert.equal(await seq, true);
    assert.equal(b.get(), 1);

    // Mid-flight cancellation stops step 1 and never launches step 2.
    const c = motionValue(0, manual.scheduler);
    const d = motionValue(0, manual.scheduler);
    let launchedSecond = false;
    const cancelledSeq = sequence([
      () => animate(c, 1, { type: 'timing', durationMs: 200, easing: linear }),
      () => {
        launchedSecond = true;
        return animate(d, 1, { type: 'timing', durationMs: 100, easing: linear });
      },
    ]);
    manual.step(50);
    cancelledSeq.stop();
    assert.equal(await cancelledSeq, false);
    assert.equal(launchedSecond, false);
  });

  it('runs parallel and stagger combinators with clean cancellation', async () => {
    const manual = createManualScheduler();
    const x = motionValue(0, manual.scheduler);
    const y = motionValue(0, manual.scheduler);

    const par = parallel([
      () => animate(x, 10, { type: 'timing', durationMs: 100, easing: linear }),
      () => animate(y, 20, { type: 'timing', durationMs: 200, easing: linear }),
    ]);

    manual.step(100);
    assert.equal(x.get(), 10);
    assert.equal(y.get(), 10);
    manual.step(100);
    assert.equal(await par, true);
    assert.equal(y.get(), 20);

    // Stagger with 50ms interval across 3 items.
    const items = [
      motionValue(0, manual.scheduler),
      motionValue(0, manual.scheduler),
      motionValue(0, manual.scheduler),
    ];
    const started = [];
    const stag = stagger(
      50,
      items.map((mv, idx) => () => {
        started.push(idx);
        return animate(mv, 1, { type: 'timing', durationMs: 100, easing: linear });
      }),
      manual.scheduler
    );

    assert.deepEqual(started, [0]);
    manual.step(50);
    assert.deepEqual(started, [0, 1]);
    manual.step(50);
    assert.deepEqual(started, [0, 1, 2]);
    assert.equal(items[0].get(), 1);
    manual.step(100);
    assert.equal(await stag, true);
    assert.deepEqual(
      items.map((mv) => mv.get()),
      [1, 1, 1]
    );

    // Cancel stagger before final step launches.
    const cancelItems = [
      motionValue(0, manual.scheduler),
      motionValue(0, manual.scheduler),
      motionValue(0, manual.scheduler),
    ];
    const cancelStarted = [];
    const cancelledStag = stagger(
      100,
      cancelItems.map((mv, idx) => () => {
        cancelStarted.push(idx);
        return animate(mv, 1, { type: 'timing', durationMs: 100, easing: linear });
      }),
      manual.scheduler
    );
    manual.step(50);
    cancelledStag.stop();
    assert.equal(await cancelledStag, false);
    assert.deepEqual(cancelStarted, [0]);
  });
});
