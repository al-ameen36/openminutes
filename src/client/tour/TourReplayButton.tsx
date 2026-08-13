import { CircleHelp } from 'lucide-react';

/** Round "?" help button that replays the current page's onboarding tour. */
export function TourReplayButton({
  onClick,
  label = 'Replay the tour',
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid size-9 place-items-center rounded-full border border-desk-line text-desk-400 transition-colors hover:border-honey-400/40 hover:bg-honey-400/10 hover:text-honey-300"
    >
      <CircleHelp className="size-4" aria-hidden />
    </button>
  );
}
