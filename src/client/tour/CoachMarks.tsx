import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { TourStep } from './steps';
import { completeTour, type TourStage } from './storage';
import { cn } from '~/client/lib/format';
import { Button } from '~/client/components/ui/Button';

type Placement = { left: number; top: number; side: 'above' | 'below' };

const TOOLTIP_WIDTH = 320;
const TOOLTIP_MARGIN = 8;
const TOOLTIP_GAP = 14;
const SPOTLIGHT_PAD = 8;
const SETTLE_DELAY_MS = 400;
/** How long we wait for a step's target to appear before skipping it. */
const TARGET_RETRY_MS = 100;
const TARGET_RETRY_LIMIT = 10;

/**
 * A lightweight coach-marks overlay. Highlights one `[data-tour="…"]` element
 * at a time with a spotlight + tooltip card, and advances on Next/back, arrow
 * keys, Enter or a backdrop click. Completing or skipping marks the stage as
 * seen in localStorage.
 */
export function CoachMarks({
  steps,
  stage,
  accountKey,
  onFinish,
  onStepChange,
  startIndex = 0,
}: {
  steps: TourStep[];
  stage: TourStage;
  accountKey: string;
  onFinish: () => void;
  /** Fired when a step becomes active, so pages can surface its target. */
  onStepChange?: (step: TourStep) => void;
  /** Open the tour at this step instead of the first (e.g. a contextual tip). */
  startIndex?: number;
}) {
  const [index, setIndex] = useState(startIndex);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const step = steps[index];

  const finish = useCallback(() => {
    completeTour(stage, accountKey);
    onFinish();
  }, [stage, accountKey, onFinish]);

  const next = useCallback(() => {
    setIndex((i) => (i >= steps.length ? i : i + 1));
  }, [steps.length]);

  const back = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  // Advance, or wrap up once the last step is left.
  useEffect(() => {
    if (!step) finish();
  }, [step, finish]);

  // Measure the target when the step changes (after the page settles). The
  // page is told about the step first so it can reveal the target (e.g. switch
  // tabs); a bounded retry covers the render that follows.
  useEffect(() => {
    if (!step) return;
    onStepChange?.(step);
    let cancelled = false;
    let attempt = 0;
    let timer: number | undefined;
    const find = () => {
      if (cancelled) return;
      const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (!target) {
        if (attempt < TARGET_RETRY_LIMIT) {
          attempt += 1;
          timer = window.setTimeout(find, TARGET_RETRY_MS);
        } else {
          setIndex((i) => i + 1);
        }
        return;
      }
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      timer = window.setTimeout(() => {
        if (cancelled) return;
        setRect(target.getBoundingClientRect());
      }, SETTLE_DELAY_MS);
    };
    find();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [step, onStepChange]);

  // Keep the spotlight glued to the target while the page scrolls/resizes.
  useEffect(() => {
    if (!step) return;
    let raf = 0;
    const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    const measure = () => {
      raf = 0;
      if (target) setRect(target.getBoundingClientRect());
    };
    const onScrollResize = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', onScrollResize, {
      capture: true,
      passive: true,
    });
    window.addEventListener('resize', onScrollResize);
    return () => {
      window.removeEventListener('scroll', onScrollResize, { capture: true });
      window.removeEventListener('resize', onScrollResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [step]);

  // Position the tooltip beside the spotlight.
  useLayoutEffect(() => {
    if (!rect) {
      setPlacement(null);
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const height = tooltipRef.current?.offsetHeight ?? 190;
    const left = Math.min(
      Math.max(rect.left + rect.width / 2 - TOOLTIP_WIDTH / 2, TOOLTIP_MARGIN),
      vw - TOOLTIP_WIDTH - TOOLTIP_MARGIN,
    );
    const spaceBelow = vh - rect.bottom - TOOLTIP_GAP;
    const spaceAbove = rect.top - TOOLTIP_GAP;
    const side = spaceBelow >= height || spaceBelow >= spaceAbove ? 'below' : 'above';
    const top =
      side === 'below'
        ? Math.min(rect.bottom + TOOLTIP_GAP, vh - height - TOOLTIP_MARGIN)
        : Math.max(rect.top - TOOLTIP_GAP - height, TOOLTIP_MARGIN);
    setPlacement({ left, top, side });
  }, [rect, index]);

  // Keyboard controls + focus the card so key events land predictably.
  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      else if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, next, back, finish]);

  useEffect(() => {
    tooltipRef.current?.focus();
  }, [index]);

  if (!step) return null;

  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[60]">
      {rect && (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-2xl border border-honey-400/60"
          style={{
            left: rect.left - SPOTLIGHT_PAD,
            top: rect.top - SPOTLIGHT_PAD,
            width: rect.width + SPOTLIGHT_PAD * 2,
            height: rect.height + SPOTLIGHT_PAD * 2,
            boxShadow: '0 0 0 100vmax rgb(16 18 28 / 0.8)',
          }}
        />
      )}

      <button
        type="button"
        aria-label="Next step"
        className="fixed inset-0 cursor-pointer"
        onClick={next}
      />

      {placement && (
        <div
          ref={tooltipRef}
          role="dialog"
          aria-label={step.title}
          tabIndex={-1}
          className="fade-up fixed z-10 rounded-2xl border border-desk-line bg-desk-900 p-5 text-white shadow-xl shadow-black/50 focus:outline-none"
          style={{
            left: placement.left,
            top: placement.top,
            width: TOOLTIP_WIDTH,
          }}
        >
          <span
            aria-hidden
            className={cn(
              'absolute size-3 rotate-45 border-desk-line bg-desk-900',
              placement.side === 'below'
                ? '-top-1.5 left-1/2 -translate-x-1/2 border-l border-t'
                : '-bottom-1.5 left-1/2 -translate-x-1/2 border-b border-r',
            )}
          />

          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-lg font-medium text-white">{step.title}</h2>
            <span className="shrink-0 text-xs tabular-nums text-desk-500">
              {index + 1} / {steps.length}
            </span>
          </div>

          <p className="mt-2 text-sm leading-relaxed text-desk-400">{step.body}</p>

          <div className="mt-5 flex items-center justify-between gap-2">
            <Button type="button" variant="tertiary" size="compact" onClick={finish}>
              Skip
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={back}
                disabled={index === 0}
              >
                Back
              </Button>
              <Button type="button" size="compact" onClick={next}>
                {last ? 'Done' : 'Next'}
              </Button>
            </div>
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {step.title}
          </p>
        </div>
      )}
    </div>
  );
}
