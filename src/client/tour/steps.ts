import type { TourStage } from './storage';

export type TourStep = {
  /** Matches a `data-tour` attribute on the element to highlight. */
  target: string;
  title: string;
  body: string;
  /** When false the step is skipped (target not present / not applicable). */
  show?: boolean;
  /** Switches the workspace to this tab before the step is shown. */
  tab?: 'minutes' | 'transcript';
};

export type TourScript = {
  stage: TourStage;
  steps: TourStep[];
};

/** Filters out conditional steps whose predicate resolved to false. */
export function activeSteps(script: TourScript): TourStep[] {
  return script.steps.filter((step) => step.show !== false);
}

/**
 * Home page tour: how to get a recording in and where it lands afterwards.
 * The recordings step is skipped for brand-new users (no jobs yet).
 */
export function homeTour(hasRecordings: boolean): TourScript {
  return {
    stage: 'home',
    steps: [
      {
        target: 'dropzone',
        title: 'Add a meeting recording',
        body: 'Drag a recording in here or browse from your computer. Add several files and drag them into the order you want — we measure each one and stack them on a single timeline before writing the minutes.',
      },
      {
        target: 'clean-audio',
        title: 'Clean audio first',
        body: 'Noisy recordings transcribe worse. Head to the Clean audio studio to strip background noise and shrink the file before you upload.',
      },
      {
        target: 'upload-reorder',
        title: 'Order your recordings',
        body: 'Selected a few files? Drag them into the order you want — we measure each one and stack them on one timeline when we transcribe.',
      },
      {
        target: 'recordings',
        title: 'Your recordings',
        body: 'Every recording you upload lands here. Click one to reopen it, rename it, or delete it with the trash icon.',
        show: hasRecordings,
      },
    ],
  };
}

/**
 * Workspace tour: what a finished workspace contains and what the owner can
 * do. Steps are ordered so each tab is visited once — the minutes-tab steps
 * first, then a single switch to the transcript tab for the editing steps.
 * AI and sharing steps drop out when those features are unavailable.
 */
/**
 * Clean page tour: what to drop in, how the two knobs work, and where the
 * cleaned file goes. The dropzone step only shows while no file is picked;
 * once a recording is chosen the card swaps to the file panel, so the tour
 * leads with the sliders instead.
 */
export function cleanTour(hasFile: boolean, hasCleaned: boolean): TourScript {
  return {
    stage: hasCleaned ? 'clean-done' : hasFile ? 'clean-config' : 'clean',
    steps: [
      {
        target: 'clean-dropzone',
        title: 'Choose a recording',
        body: 'Drop a recording here or browse from your computer. Everything runs in your browser — your audio never leaves this page.',
        show: !hasFile,
      },
      {
        target: 'clean-format',
        title: 'Pick the output format',
        body: 'Choose how the cleaned audio is saved. Opus is the smallest and the default; MP3, M4A and WAV are handy when you need wider playback compatibility.',
        show: hasFile && !hasCleaned,
      },
      {
        target: 'clean-strength',
        title: 'Tune the cleaning',
        body: 'Drag Cleaning to set how much background noise is removed. Gentler keeps more of the original sound; Strong removes more noise but can dull the audio.',
        show: hasFile && !hasCleaned,
      },
      {
        target: 'clean-compression',
        title: 'Tune the compression',
        body: 'Compression trades quality for size. A smaller file uploads and transcribes faster; the kbps readout shows the exact bitrate.',
        show: hasFile && !hasCleaned,
      },
      {
        target: 'clean-submit',
        title: 'Clean the audio',
        body: 'Press Clean audio to start. Everything happens right here in your browser.',
        show: hasFile && !hasCleaned,
      },
      {
        target: 'clean-preview',
        title: 'Preview the result',
        body: 'Play the cleaned audio right here before you save it. Not happy with it? Tweak the Cleaning or Compression sliders and run Clean audio again.',
        show: hasCleaned,
      },
      {
        target: 'clean-download',
        title: 'Download the result',
        body: 'Once it sounds right, download the cleaned file, then upload it from the home page to get your minutes.',
        show: hasCleaned,
      },
    ],
  };
}

export function workspaceTour(opts: {
  aiEnabled: boolean;
  canShare: boolean;
  hasEdits: boolean;
}): TourScript {
  return {
    stage: 'workspace',
    steps: [
      {
        target: 'workspace-tabs',
        tab: 'minutes',
        title: 'Minutes and transcript',
        body: 'Switch between the meeting minutes — decisions, action items and discussion points — and the full word-for-word transcript, where you can fix mistakes.',
      },
      {
        target: 'workspace-title',
        tab: 'minutes',
        title: 'Rename and personalize',
        body: 'Click the title to edit it in place — no menu needed. Below the content you can name each speaker once and it updates across the minutes and transcript.',
      },
      {
        target: 'workspace-reorder',
        tab: 'minutes',
        title: 'Order the recordings',
        body: 'Drag a recording to where it belongs on the timeline. The transcript re-keys itself around the new order, so the minutes always match how the meeting actually went.',
      },
      {
        target: 'workspace-retime',
        tab: 'minutes',
        title: 'Set where each recording starts',
        body: "Adjust a recording's start time and everything after it shifts along — handy when one file doesn't begin right where the last one ended.",
      },
      {
        target: 'workspace-add-recording',
        tab: 'minutes',
        title: 'Add another recording',
        body: 'Meetings often span more than one file. Add another recording to continue the same timeline, then drag each one into place.',
      },
      {
        target: 'workspace-ai',
        tab: 'minutes',
        title: 'AI insights',
        body: 'Generate or regenerate the structured insights, and use the templates to produce compact minutes or a formal site meeting report in one click.',
        show: opts.aiEnabled,
      },
      {
        target: 'workspace-share',
        tab: 'minutes',
        title: 'Share the workspace',
        body: 'Share a link to the minutes. Add a password so only people who know it can edit.',
        show: opts.canShare,
      },
      {
        target: 'transcript-edit',
        tab: 'transcript',
        title: 'Correct the transcript',
        body: 'Select any words you want to fix and choose Edit. Your corrections save instantly and appear in green.',
      },
      {
        target: 'transcript-search',
        tab: 'transcript',
        title: 'Search and download',
        body: 'Find a phrase and hop between matches with the arrows, or download the whole transcript as a plain-text file.',
      },
      {
        target: 'transcript-speaker',
        tab: 'transcript',
        title: 'Name the speakers',
        body: 'Click a speaker name on any line and type who it is. The name updates everywhere that speaker appears.',
      },
      {
        target: 'transcript-note',
        tab: 'transcript',
        title: 'Annotate the transcript',
        body: 'Hover a paragraph and click the + to pin a note. Amber note cards keep follow-ups right where the discussion happened.',
      },
      {
        target: 'transcript-history',
        tab: 'transcript',
        title: 'See what changed',
        body: 'Every correction is tracked here — who made it and when — so the pristine transcript always stays one click away.',
        show: opts.hasEdits,
      },
    ],
  };
}
