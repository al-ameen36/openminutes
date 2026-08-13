import type { MeetingMinutes, Point } from '~/shared/types';
import { formatMs, languageLabel, speakerDisplayName } from '~/client/lib/format';

export type MinutesTemplateId = 'compact' | 'formal';

export const MINUTES_TEMPLATES: {
  id: MinutesTemplateId;
  label: string;
  description: string;
}[] = [
  {
    id: 'compact',
    label: 'Compact minutes',
    description: 'The current summary-style layout, ready to print.',
  },
  {
    id: 'formal',
    label: 'Formal site meeting',
    description: 'An agenda-style document with numbered sections and an attendance table.',
  },
];

/** Marker used wherever the transcript did not yield a value the template needs. */
export const PLACEHOLDER = '[to be confirmed]';

export const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Resolved participant + meta info shared by all export renderers. */
export type MinutesDocument = {
  title: string;
  metaLines: string[];
  participants: { label: string; name: string }[];
  sections: { heading: string; items: { text: string; attribution: string | null }[] }[];
  empty: boolean;
};

export function buildMinutesDocument(
  minutes: MeetingMinutes,
  speakerNames: Record<string, string>,
): MinutesDocument {
  const resolved: Record<string, string> = {};
  const resolveName = (label: string, detected: string | null) => {
    if (!(label in resolved)) {
      resolved[label] = speakerDisplayName(label, speakerNames, detected);
    }
    return resolved[label];
  };

  const participants = minutes.participants.map((p) => ({
    ...p,
    name: resolveName(p.label, p.name),
  }));

  const metaLines = [
    minutes.date
      ? `${minutes.date.text}${minutes.date.certainty === 'approximate' ? ' (approx.)' : ''}`
      : null,
    minutes.durationMs != null ? formatMs(minutes.durationMs) : null,
    languageLabel(minutes.language),
  ].filter(Boolean) as string[];

  const pointItems = (points: Point[]) =>
    points.map((p) => ({
      text: p.text,
      attribution: p.speaker ? resolveName(p.speaker, null) : null,
    }));

  const sections: MinutesDocument['sections'] = [];
  if (minutes.discussionPoints.length > 0)
    sections.push({
      heading: 'Discussion and comments',
      items: pointItems(minutes.discussionPoints),
    });
  if (minutes.decisions.length > 0)
    sections.push({ heading: 'Decisions', items: pointItems(minutes.decisions) });
  if (minutes.actionItems.length > 0)
    sections.push({
      heading: 'Action items',
      items: minutes.actionItems.map((a) => ({
        text: a.task,
        attribution: a.owner,
      })),
    });
  if (minutes.conclusions.length > 0)
    sections.push({ heading: 'Conclusion', items: pointItems(minutes.conclusions) });

  const empty =
    minutes.discussionPoints.length === 0 &&
    minutes.decisions.length === 0 &&
    minutes.actionItems.length === 0 &&
    minutes.conclusions.length === 0;

  return { title: minutes.title, metaLines, participants, sections, empty };
}

/** "Team Sync" -> "team-sync.html" */
export function minutesFilename(minutes: MeetingMinutes): string {
  const slug = minutes.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'minutes'}.html`;
}

/** A formal-section item rendered as an uppercase-lettered point (A., B., C.). */
export type FormalItem = {
  letter: string;
  text: string;
  attribution: string | null;
};

/** A single major section in the formal template (decimal numbering, e.g. 2.0). */
export type FormalSection = {
  number: string;
  heading: string;
  paragraphNumber: string;
  attendance?: { no: string; name: string; phone: string; designation: string }[];
  items?: FormalItem[];
  footnote?: string;
};

/** Fully resolved, framework-agnostic representation of the formal template. */
export type FormalMinutes = {
  title: string;
  date: string;
  time: string;
  location: string;
  sections: FormalSection[];
  closing: { mover: string; seconded: string; time: string; nextMeeting: string };
};

const letterFor = (i: number): string => String.fromCharCode(65 + i);

/**
 * Resolves the flat extracted content into the hierarchical formal structure:
 * decimal-numbered sections, a single numbered paragraph per section holding a
 * lettered (A./B./C.) list of points. Fields the transcript can't supply
 * (time, location, phone, designation, mover/seconded) are flagged, not faked.
 */
export function buildFormalMinutes(
  minutes: MeetingMinutes,
  speakerNames: Record<string, string>,
): FormalMinutes {
  const resolve = (label: string, detected: string | null) =>
    speakerDisplayName(label, speakerNames, detected);

  const title = minutes.title.toUpperCase();
  const date = minutes.date
    ? `${minutes.date.text}${minutes.date.certainty === 'approximate' ? ' (approx.)' : ''}`
    : PLACEHOLDER;

  const attendance = minutes.participants.map((p, i) => ({
    no: String(i + 1),
    name: resolve(p.label, p.name),
    phone: PLACEHOLDER,
    designation: PLACEHOLDER,
  }));

  const pointItems = (points: Point[]): { text: string; attribution: string | null }[] =>
    points.map((p) => ({
      text: p.text,
      attribution: p.speaker ? resolve(p.speaker, null) : null,
    }));

  const sections: FormalSection[] = [];
  let n = 0;
  const add = (
    heading: string,
    block: {
      attendance?: FormalSection['attendance'];
      items?: { text: string; attribution: string | null }[];
      footnote?: string;
    },
  ) => {
    const hasContent =
      (block.attendance && block.attendance.length > 0) ||
      (block.items && block.items.length > 0) ||
      block.footnote;
    if (!hasContent) return;
    n += 1;
    sections.push({
      number: `${n}.0`,
      heading: heading.toUpperCase(),
      paragraphNumber: `${n}.1`,
      attendance: block.attendance,
      items: block.items?.map((it, i) => ({ letter: letterFor(i), ...it })),
      footnote: block.footnote,
    });
  };

  add('Attendance', { attendance });
  add('Discussion and Comments', { items: pointItems(minutes.discussionPoints) });
  add('Decisions', { items: pointItems(minutes.decisions) });
  add('Action Items', {
    items: minutes.actionItems.map((a) => ({ text: a.task, attribution: a.owner })),
    footnote:
      'Responsible parties are shown where identified. Deadlines were not captured from the recording and require confirmation.',
  });
  add('Conclusion and Adjournment', { items: pointItems(minutes.conclusions) });

  return {
    title,
    date,
    time: PLACEHOLDER,
    location: PLACEHOLDER,
    sections,
    closing: {
      mover: PLACEHOLDER,
      seconded: PLACEHOLDER,
      time: PLACEHOLDER,
      nextMeeting: PLACEHOLDER,
    },
  };
}

/**
 * A self-contained HTML document that can be opened and printed to PDF.
 * Everything is inline (CSS, fonts via system stack) so it renders anywhere.
 */
export function buildMinutesHtml(input: {
  template: MinutesTemplateId;
  minutes: MeetingMinutes;
  speakerNames: Record<string, string>;
}): string {
  const { template, minutes, speakerNames } = input;

  if (template === 'compact') {
    const doc = buildMinutesDocument(minutes, speakerNames);
    return page(doc.title, compactBody(doc, speakerNames));
  }

  return page(
    minutes.title.toUpperCase(),
    formalBodyHtml(buildFormalMinutes(minutes, speakerNames)),
  );
}

function compactBody(doc: MinutesDocument, speakerNames: Record<string, string>): string {
  const metaLine = doc.metaLines.join(' · ');

  const body = `
<h1>${esc(doc.title)}</h1>
${metaLine ? `<p class="muted">${metaLine}</p>` : ''}

${
  doc.participants.length
    ? `
<section class="no-break">
  <h2>Participants</h2>
  <p>${doc.participants.map((p) => esc(p.name ?? speakerDisplayName(p.label, speakerNames, null))).join(' · ')}</p>
</section>`
    : ''
}

${doc.sections
  .map(
    (s) => `<section class="no-break">
  <h2>${esc(s.heading)}</h2>
  <ol>
    ${s.items
      .map(
        (item) =>
          `<li>${esc(item.text)}${item.attribution ? ` <span class="muted">— ${esc(item.attribution)}</span>` : ''}</li>`,
      )
      .join('\n    ')}
  </ol>
</section>`,
  )
  .join('\n\n')}

${emptyFallback(doc)}`;
  return body;
}

function formalBodyHtml(f: FormalMinutes): string {
  const meta = `
<p class="meta"><strong>DATE:</strong> ${esc(f.date)}</p>
<p class="meta"><strong>TIME:</strong> ${esc(f.time)}</p>
<p class="meta"><strong>LOCATION:</strong> ${esc(f.location)}</p>`;

  const sections = f.sections
    .map((s) => {
      if (s.attendance) {
        const rows = s.attendance
          .map(
            (r) => `<tr>
  <td>${esc(r.no)}</td>
  <td>${esc(r.name)}</td>
  <td>${esc(r.phone)}</td>
  <td>${esc(r.designation)}</td>
</tr>`,
          )
          .join('\n');
        return `<section class="no-break">
  <h2>${esc(s.number)} ${esc(s.heading)}</h2>
  <table class="attend">
    <thead><tr><th>No.</th><th>NAME</th><th>PHONE NUMBER</th><th>DESIGNATION</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
</section>`;
      }

      const items = (s.items ?? [])
        .map(
          (it) =>
            `<li>${esc(it.letter)}. ${esc(it.text)}${it.attribution ? ` <span class="muted">— ${esc(it.attribution)}</span>` : ''}</li>`,
        )
        .join('\n');
      return `<section class="no-break">
  <h2>${esc(s.number)} ${esc(s.heading)}</h2>
  <p class="pnum">${esc(s.paragraphNumber)}</p>
  <ul class="lettered">
${items}
  </ul>
  ${s.footnote ? `<p class="muted">${esc(s.footnote)}</p>` : ''}
</section>`;
    })
    .join('\n\n');

  const closing = `
<section class="no-break">
  <p><strong>Moved by:</strong> ${esc(f.closing.mover)}</p>
  <p><strong>Seconded by:</strong> ${esc(f.closing.seconded)}</p>
  <p><strong>Time:</strong> ${esc(f.closing.time)}</p>
  <p><strong>Next meeting:</strong> ${esc(f.closing.nextMeeting)}</p>
</section>`;

  const signoff = `
<div class="no-break signoff">
  <p>SIGNED: ______________________&nbsp;&nbsp;DATE: ______________________</p>
  <p class="muted">Meeting minutes generated by OpenMinutes</p>
</div>`;

  return `<h1>${esc(f.title)}</h1>
${meta}
${sections}
${closing}
${signoff}`;
}

function page(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    color: #191919;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    font-size: 14px;
    line-height: 1.55;
  }
  h1 { margin-top: 0; text-transform: uppercase; }
  h2 {
    margin: 26px 0 10px;
    font-size: 15px;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .meta { margin: 2px 0; }
  .pnum { font-weight: 600; margin: 8px 0 2px; }
  .muted { color: #666; font-size: 12.5px; }
  .lettered { list-style: none; padding-left: 1.4em; margin: 4px 0; }
  .lettered li { margin: 4px 0; }
  th, td { vertical-align: top; }
  table { border-collapse: collapse; width: 100%; }
  .attend th, .attend td {
    border: 1px solid #c9c9c9;
    padding: 5px 8px;
    text-align: left;
    font-size: 13px;
  }
  .attend th { background: #f4f4f4; }
  .signoff { margin-top: 48px; }
  @media print {
    a { color: inherit; text-decoration: none; }
    .no-break { break-inside: avoid; }
  }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function emptyFallback(doc: MinutesDocument): string {
  if (!doc.empty) return '';
  return '<p class="muted">No discussion points, decisions or action items could be reliably identified in this recording.</p>';
}
