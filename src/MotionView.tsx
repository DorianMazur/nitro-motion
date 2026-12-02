import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  View,
  type ViewProps,
  type ViewRef,
} from 'nitro-ui-renderer';
import {
  createMotionComponent,
  type MotionProps,
  type PressGestureFactory,
} from './createMotionComponent.js';

type NitroGesture = NonNullable<ViewProps['gestureRecognizers']>[number];

const nitroPressFactory: PressGestureFactory<NitroGesture> = {
  create(onPressChange) {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture) => {
      if (gesture.state === GestureRecognizerState.Began) {
        onPressChange(true);
      } else if (
        gesture.state === GestureRecognizerState.Ended ||
        gesture.state === GestureRecognizerState.Cancelled ||
        gesture.state === GestureRecognizerState.Failed
      ) {
        onPressChange(false);
      }
    };
    return {
      gesture: recognizer,
      dispose() {
        recognizer.onLongPress = undefined;
        recognizer.dispose();
      },
    };
  },
};

export type MotionViewProps = Omit<ViewProps, 'ref'> & MotionProps<ViewRef>;

/**
 * Declarative, zero-re-render animated NitroUI `<View>`.
 */
export const MotionView = createMotionComponent<
  ViewProps,
  ViewRef,
  NitroGesture
>(View, nitroPressFactory);
