import React, {
  Children,
  Fragment,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Key,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface PresenceContextValue {
  readonly isPresent: boolean;
  readonly safeToRemove: () => void;
  readonly initial: boolean;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function useIsPresent(): boolean {
  const ctx = useContext(PresenceContext);
  return ctx ? ctx.isPresent : true;
}

export function usePresence(): readonly [boolean, () => void] {
  const ctx = useContext(PresenceContext);
  if (!ctx) {
    return [true, () => {}] as const;
  }
  return [ctx.isPresent, ctx.safeToRemove] as const;
}

export function usePresenceContext(): PresenceContextValue | null {
  return useContext(PresenceContext);
}

interface PresenceChildProps {
  isPresent: boolean;
  initial: boolean;
  onSafeToRemove: () => void;
  children: ReactElement;
}

function PresenceChild({
  isPresent,
  initial,
  onSafeToRemove,
  children,
}: PresenceChildProps) {
  const safeToRemoveRef = useRef(onSafeToRemove);
  safeToRemoveRef.current = onSafeToRemove;

  const safeToRemove = useCallback(() => {
    safeToRemoveRef.current();
  }, []);

  const value = useMemo<PresenceContextValue>(
    () => ({ isPresent, safeToRemove, initial }),
    [isPresent, safeToRemove, initial]
  );

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  );
}

function collectKeyedElements(children: ReactNode, out: ReactElement[] = []): ReactElement[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      const props = child.props as { children?: ReactNode };
      collectKeyedElements(props.children, out);
      return;
    }
    out.push(child);
  });
  return out;
}

function keyOf(element: ReactElement, fallbackIndex: number): Key {
  return element.key ?? `__nitro_presence_${fallbackIndex}`;
}

interface TrackedChild {
  key: Key;
  element: ReactElement;
  isPresent: boolean;
  exitToken: number;
}

export interface AnimatePresenceProps {
  children?: ReactNode;
  /** Set `false` to skip `initial` animations on the very first render. Defaults to `true`. */
  initial?: boolean;
  /** Called once all exiting children have finished animating out and unmounted. */
  onExitComplete?: () => void;
}

/**
 * Keeps exiting keyed children mounted until their `exit` animation completes.
 * Re-mounting the same key mid-exit cancels removal and transitions back in.
 */
export function AnimatePresence({
  children,
  initial = true,
  onExitComplete,
}: AnimatePresenceProps) {
  const isFirstRenderRef = useRef(true);
  const exitCounterRef = useRef(0);
  const onExitCompleteRef = useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;

  const trackedRef = useRef<TrackedChild[]>([]);
  const [, forceUpdate] = useState(0);

  const incoming = collectKeyedElements(children);
  const incomingByKey = new Map<Key, ReactElement>();
  const incomingOrder: Key[] = [];
  for (let i = 0; i < incoming.length; i += 1) {
    const element = incoming[i]!;
    const key = keyOf(element, i);
    incomingByKey.set(key, element);
    incomingOrder.push(key);
  }

  const prevTracked = trackedRef.current;
  const nextTracked: TrackedChild[] = [];
  const seenKeys = new Set<Key>();

  // Preserve order of previously tracked children, keeping exiting ones alive.
  for (const prev of prevTracked) {
    const matchingIncoming = incomingByKey.get(prev.key);
    if (matchingIncoming !== undefined) {
      // Present (or re-entered mid-exit: bump token to invalidate stale removal).
      nextTracked.push({
        key: prev.key,
        element: matchingIncoming,
        isPresent: true,
        exitToken: prev.isPresent ? prev.exitToken : ++exitCounterRef.current,
      });
      seenKeys.add(prev.key);
    } else if (prev.isPresent) {
      // Transitioning from present -> exiting.
      nextTracked.push({
        key: prev.key,
        element: prev.element,
        isPresent: false,
        exitToken: ++exitCounterRef.current,
      });
      seenKeys.add(prev.key);
    } else {
      // Still exiting.
      nextTracked.push(prev);
      seenKeys.add(prev.key);
    }
  }

  // Append newly mounted keys in their declared order.
  for (const key of incomingOrder) {
    if (seenKeys.has(key)) continue;
    nextTracked.push({
      key,
      element: incomingByKey.get(key)!,
      isPresent: true,
      exitToken: 0,
    });
  }

  trackedRef.current = nextTracked;

  const allowInitial = isFirstRenderRef.current ? initial : true;
  useLayoutEffect(() => {
    isFirstRenderRef.current = false;
  }, []);

  const handleSafeToRemove = useCallback((key: Key, token: number) => {
    const current = trackedRef.current;
    const index = current.findIndex(
      (entry) => entry.key === key && !entry.isPresent && entry.exitToken === token
    );
    if (index === -1) return;

    const updated = current.filter((_, i) => i !== index);
    trackedRef.current = updated;
    const stillExiting = updated.some((entry) => !entry.isPresent);
    forceUpdate((n) => n + 1);
    if (!stillExiting) {
      onExitCompleteRef.current?.();
    }
  }, []);

  return (
    <>
      {nextTracked.map((entry) => (
        <PresenceChild
          key={entry.key}
          isPresent={entry.isPresent}
          initial={allowInitial}
          onSafeToRemove={() => handleSafeToRemove(entry.key, entry.exitToken)}
        >
          {entry.element}
        </PresenceChild>
      ))}
    </>
  );
}
