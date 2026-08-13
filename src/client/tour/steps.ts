import type { TourStage } from './storage';

export type TourStep = {
  /** Matches a `data-tour` attribute on the element to highlight. */
  target: string;
  title: string;
  body: string;
  /** When false the step is skipped (target not present / not applicable). */
  show?: boolean;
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
 * do. AI and sharing steps drop out when those features are unavailable.
 */
export function workspaceTour(opts: { aiEnabled: boolean; canShare: boolean }): TourScript {
  return {
    stage: 'workspace',
    steps: [
      {
        target: 'workspace-tabs',
        title: 'Minutes and transcript',
        body: 'Switch between the meeting minutes — decisions, action items and discussion points — and the full word-for-word transcript.',
      },
      {
        target: 'workspace-title',
        title: 'Rename and personalize',
        body: 'Edit the title, and click a speaker chip to give that person a name throughout the transcript and minutes.',
      },
      {
        target: 'workspace-ai',
        title: 'AI insights',
        body: 'Generate or regenerate the structured insights, and use the templates to produce an email, summary or formal minutes in one click.',
        show: opts.aiEnabled,
      },
      {
        target: 'workspace-share',
        title: 'Share the workspace',
        body: 'Share a link to the minutes. Add a password so only people who know it can edit.',
        show: opts.canShare,
      },
    ],
  };
}
