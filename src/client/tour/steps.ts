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
        body: 'Drag a recording in here or browse from your computer. We support audio like MP3, WAV and M4A, and transcribe it on the server before writing the minutes.',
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
export function cleanTour(hasFile: boolean): TourScript {
  return {
    stage: 'clean',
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
        show: hasFile,
      },
      {
        target: 'clean-strength',
        title: 'Tune the cleaning',
        body: 'Drag Cleaning to set how much background noise is removed. Gentler keeps more of the original sound; Strong removes more noise but can dull the audio.',
        show: hasFile,
      },
      {
        target: 'clean-compression',
        title: 'Tune the compression',
        body: 'Compression trades quality for size. A smaller file uploads and transcribes faster; the kbps readout shows the exact bitrate.',
        show: hasFile,
      },
      {
        target: 'clean-submit',
        title: 'Clean and download',
        body: 'Press Clean audio, then download the result and upload it from the home page to get your minutes.',
        show: hasFile,
      },
    ],
  };
}

export function workspaceTour(opts: { aiEnabled: boolean; canShare: boolean }): TourScript {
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
        body: 'Click the title to edit it in place — no menu needed. Click a speaker chip below to give that person a name across the minutes and transcript.',
      },
      {
        target: 'workspace-ai',
        tab: 'minutes',
        title: 'AI insights',
        body: 'Generate or regenerate the structured insights, and use the templates to produce an email, summary or formal minutes in one click.',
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
        target: 'transcript-speaker',
        tab: 'transcript',
        title: 'Name the speakers',
        body: 'Click a speaker name on any line and type who it is. The name updates everywhere that speaker appears.',
      },
    ],
  };
}
