import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Pointer-based drag sorting for vertical lists (desktop + touch). The whole
 * card is the drag surface; a guard skips drags that start on interactive
 * children (buttons, inputs, links). While dragging, the lifted card follows
 * the pointer and the cards around it shift aside with a short transition;
 * `onCommit(ordered)` fires once on release, only when the order changed.
 *
 * The target slot is computed from how many whole rows the pointer has
 * travelled (`Math.round(dy / rowH)`), measured once at drag start from two
 * real rows so the gap is never hard-coded. Rounding flips the slot at a
 * card's midpoint, which is also why resolution is immune to the live
 * translate transforms the other cards carry while dragging.
 *
 * On drop the drag visuals are NOT torn down until the new order has actually
 * rendered (an effect watches `items` change). The commit may be deferred a
 * frame (e.g. a TanStack Query cache update notifies subscribers on a
 * microtask); clearing the preview transforms before that would flash the old
 * order. Instead the lifted card glides into its slot with a transition, then
 * the drag state is cleared.
 */
export function useDragSort<T>({
  items,
  getId,
  onCommit,
  disabled = false,
}: {
  items: T[];
  getId: (item: T) => string;
  onCommit: (ordered: T[]) => void;
  disabled?: boolean;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragShift, setDragShift] = useState(0);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  /** True between the commit render and the "glide home" being done. */
  const [settling, setSettling] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const itemEls = useRef(new Map<string, HTMLElement>());
  const overIndexRef = useRef<number | null>(null);
  const committedRef = useRef(false);
  const settleTimer = useRef<number | null>(null);
  const session = useRef<{
    id: string;
    startIndex: number;
    startY: number;
    /** Height + gap of one row, measured from two real rows at drag start. */
    rowH: number;
  } | null>(null);

  const clearSettleTimer = useCallback(() => {
    if (settleTimer.current != null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
  }, []);

  useEffect(() => clearSettleTimer, [clearSettleTimer]);

  const itemRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) itemEls.current.set(id, el);
      else itemEls.current.delete(id);
    },
    [],
  );

  const setTarget = useCallback((index: number) => {
    if (index === overIndexRef.current) return;
    overIndexRef.current = index;
    setOverIndex(index);
  }, []);

  /** Tear the drag state down immediately (cancel, no-op drop). */
  const reset = useCallback(() => {
    clearSettleTimer();
    session.current = null;
    setDragId(null);
    setDragShift(0);
    setOverIndex(null);
    setSettling(false);
    overIndexRef.current = null;
  }, [clearSettleTimer]);

  // Once the commit actually landed (items identity changed), glide the lifted
  // card into its slot and then clear the drag state.
  useEffect(() => {
    if (!committedRef.current) return;
    committedRef.current = false;
    setOverIndex(null);
    overIndexRef.current = null;
    setSettling(true);
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      session.current = null;
      setSettling(false);
      setDragId(null);
      setDragShift(0);
    }, 160);
  }, [items]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      if (disabled || dragId || e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, input, a, label')) return;
      const card = target.closest('[data-drag-id]') as HTMLElement | null;
      const id = card?.dataset.dragId;
      if (!id) return;
      const index = items.findIndex((item) => getId(item) === id);
      if (index === -1) return;
      const rows = items
        .map((item) => itemEls.current.get(getId(item)))
        .filter((el): el is HTMLElement => !!el);
      const rowH =
        rows.length > 1
          ? (rows[1]?.getBoundingClientRect().top ?? 0) -
            (rows[0]?.getBoundingClientRect().top ?? 0)
          : card.offsetHeight;
      session.current = { id, startIndex: index, startY: e.clientY, rowH };
      setDragId(id);
      setDragShift(0);
      setTarget(index);
      listRef.current?.setPointerCapture(e.pointerId);
    },
    [disabled, dragId, items, getId, setTarget],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      const s = session.current;
      if (!s) return;
      if (e.pointerType === 'mouse') e.preventDefault();
      const dy = e.clientY - s.startY;
      setDragShift(dy);
      setTarget(Math.max(0, Math.min(items.length - 1, s.startIndex + Math.round(dy / s.rowH))));
    },
    [items.length, setTarget],
  );

  const finish = useCallback(() => {
    const s = session.current;
    if (!s) return;
    const target = overIndexRef.current;
    if (s.startIndex === target) {
      reset();
      return;
    }
    const next = [...items];
    const [moved] = next.splice(s.startIndex, 1);
    next.splice(target ?? s.startIndex, 0, moved);
    // session stays populated until the settle completes: the dragged card's
    // style needs startIndex/rowH to offset the transform by its new slot.
    committedRef.current = true;
    onCommit(next);
  }, [items, onCommit, reset]);

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      try {
        listRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Not captured (e.g. pointer released outside the document).
      }
      finish();
    },
    [finish],
  );

  const onPointerCancel = useCallback(() => {
    reset();
  }, [reset]);

  /** Translate/transition style for one card, or null when not being dragged. */
  const dragStyle = (id: string, index: number): React.CSSProperties | null => {
    if (!dragId) return null;
    if (id === dragId) {
      if (settling) {
        return {
          transform: 'translateY(0)',
          transition: 'transform 150ms ease',
          pointerEvents: 'none',
          position: 'relative',
          zIndex: 10,
        };
      }
      const s = session.current;
      // Once committed, the card's natural position has moved to its new slot
      // (index - startIndex rows). Offset the dragShift by that delta, or the
      // transform stacks on the new slot and the card bounces a full travel
      // distance before settling back.
      const slotDelta = s && index !== s.startIndex ? (index - s.startIndex) * s.rowH : 0;
      return {
        transform: `translateY(${dragShift - slotDelta}px)`,
        transition: 'none',
        pointerEvents: 'none',
        position: 'relative',
        zIndex: 10,
      };
    }
    if (settling || committedRef.current || overIndex == null) return null;
    const s = session.current;
    if (!s) return null;
    const shift =
      overIndex > s.startIndex && index > s.startIndex && index <= overIndex
        ? -s.rowH
        : overIndex < s.startIndex && index >= overIndex && index < s.startIndex
          ? s.rowH
          : 0;
    return shift === 0
      ? null
      : { transform: `translateY(${shift}px)`, transition: 'transform 120ms ease' };
  };

  return {
    listRef,
    itemRef,
    dragId,
    overIndex,
    dragStyle,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
