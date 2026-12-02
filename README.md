# nitro-motion

Declarative, physics-driven animations, `MotionValue`s, and `<AnimatePresence>` for [NitroUI](https://github.com/margelo/nitro-ui) — **pure TypeScript, zero native code, zero worklets**.

## Why zero native code?

NitroUI runs Hermes and React synchronously on the native UI thread with display-synced `requestAnimationFrame` (`CADisplayLink` / `Choreographer`) and direct native `View` property mutations (`setTranslation`, `setScale`, `setRotation`, `opacity`, `cornerRadius`, `setBackgroundColor`).

That means `nitro-motion` installs instantly with **no `nitro.json`, no Swift/Kotlin compilation, and no `nitro-core` version pinning**, while still driving 60/120fps springs, gestures, and multi-transform animations with **zero per-frame React re-renders** (and avoiding multi-transform snapping issues in imperative `view.animate` blocks).

## Installation

```sh
bun add nitro-motion
# or
npm install nitro-motion
```

Peer dependencies: `react >= 18` and (for `nitro-motion/react`) `nitro-ui-renderer >= 0.2.0`.

## Quick Start

### Declarative `<MotionView>` & `whilePress`

```tsx
import { MotionView } from 'nitro-motion/react';
import { Text } from 'nitro-ui-renderer';

export function PressableCard({ open }: { open: boolean }) {
  return (
    <MotionView
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: open ? 1.04 : 1,
        cornerRadius: open ? 24 : 16,
      }}
      whilePress={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 280, damping: 26 }}
      layout={{ padding: 20 }}
      style={{ background: '#1c1c1e' }}
    >
      <Text color="#ffffff">Tap or hold</Text>
    </MotionView>
  );
}
```

### `<AnimatePresence>` (deferred exit & mid-exit re-entry)

```tsx
import { AnimatePresence, MotionView } from 'nitro-motion/react';

export function Toast({ visible }: { visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <MotionView
          key="toast"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'timing', durationMs: 220 }}
          layout={{ padding: 14 }}
          style={{ background: '#111111', cornerRadius: 12 }}
        />
      )}
    </AnimatePresence>
  );
}
```

### `useMotionValue`, `useTransform`, and `usePanMotion`

```tsx
import { MotionView, useMotionValue, usePanMotion, useTransform } from 'nitro-motion/react';

export function DraggableCard() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-180, 0, 180], [-12, 0, 12], { extrapolate: 'clamp' });
  const pan = usePanMotion({
    x,
    y,
    snapTo: { x: 0, y: 0 },
    spring: { stiffness: 300, damping: 28 },
  });

  return (
    <MotionView
      motionStyle={{ x, y, rotate }}
      gestureRecognizers={[pan]}
      layout={{ width: 220, height: 140 }}
      style={{ background: '#007aff', cornerRadius: 20 }}
    />
  );
}
```

### Orchestration (`animate`, `sequence`, `parallel`, `stagger`)

```ts
import { animate, motionValue, sequence, stagger } from 'nitro-motion';

const a = motionValue(0);
const b = motionValue(0);

const controls = sequence([
  () => animate(a, 1, { type: 'spring', stiffness: 300, damping: 28 }),
  () =>
    stagger(60, [
      () => animate(b, 1, { type: 'timing', durationMs: 240 }),
    ]),
]);

// Awaitable (`true` if finished, `false` if cancelled) and interruptible:
controls.stop();
const completed = await controls;
```

## API Overview

### `nitro-motion` (pure TypeScript — works in Node & Hermes)
- **Values & Clock:** `MotionValue`, `motionValue`, `ProgressClock`, `getDefaultScheduler`
- **Easings:** `linear`, `easeIn`, `easeOut`, `easeInOut`, `easeOutCubic`, `cubicBezier(x1, y1, x2, y2)`
- **Interpolation & Color:** `lerp`, `clamp`, `interpolate`, `parseColor`, `formatColorHex`, `mixColor`, `interpolateColor`
- **Orchestration:** `animate`, `sequence`, `parallel`, `stagger`

### `nitro-motion/react` (React + NitroUI bindings)
- **Components:** `MotionView`, `createMotionComponent`, `AnimatePresence`
- **Hooks:** `useMotionValue`, `useSpring`, `useTransform`, `useMotionValueEvent`, `useProgressEffect`, `usePresence`, `useIsPresent`
- **Gestures:** `usePanMotion`, `bindPanRecognizer`

## License

MIT © Dorian Mazur
