import { PartPicker } from '~/client/components/upload/PartPicker';

/** The home-page uploader: a meeting picker that creates a new job. */
export function Dropzone({
  maxBytes,
  onJobCreated,
  tourTarget,
  onPartsChange,
}: {
  /** Server-configured upload limit, provided by the home route loader. */
  maxBytes: number;
  onJobCreated: (jobId: string) => void;
  /** Optional `data-tour` hook so the onboarding overlay can highlight this. */
  tourTarget?: string;
  /** Fired whenever the number of selected files changes (0 → 1+). */
  onPartsChange?: (count: number) => void;
}) {
  return (
    <PartPicker
      maxBytes={maxBytes}
      onSubmitted={onJobCreated}
      tourTarget={tourTarget}
      onPartsChange={onPartsChange}
    />
  );
}
