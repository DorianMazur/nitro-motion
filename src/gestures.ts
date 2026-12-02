import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  type ViewRef,
} from 'nitro-ui-renderer';
import {
  bindPanRecognizer,
  type PanMotionOptions,
  type PanRecognizerLike,
} from './panBinding.js';

export {
  bindPanRecognizer,
  type PanEndEvent,
  type PanMotionOptions,
  type PanPoint,
  type PanRecognizerLike,
} from './panBinding.js';

/**
 * Creates a NitroUI `PanGestureRecognizer` connected directly to `MotionValue`s,
 * feeding release velocity into spring settle animations.
 */
export function usePanMotion(
  options: PanMotionOptions<ViewRef>
): PanGestureRecognizer {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const recognizer = useMemo(() => {
    // Keep enum alignment verified against nitro-ui-renderer at compile time.
    void GestureRecognizerState.Began;
    return new PanGestureRecognizer();
  }, []);

  useLayoutEffect(() => {
    const unbind = bindPanRecognizer<ViewRef>(
      recognizer as unknown as PanRecognizerLike<ViewRef>,
      () => optionsRef.current
    );
    return () => {
      unbind();
      recognizer.dispose();
    };
  }, [recognizer]);

  return recognizer;
}
