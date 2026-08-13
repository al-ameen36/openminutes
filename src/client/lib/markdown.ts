/** Inline run inside a block (markdown `**bold**`, `*italic*`, `` `code` ``). */
export type MarkdownRun = { text: string; bold?: boolean; italic?: boolean };

export type MarkdownBlock =
  | { type: 'heading'; level: number; content: MarkdownRun[] }
  | { type: 'paragraph'; content: MarkdownRun[] }
  | { type: 'bullet'; items: MarkdownRun[][] }
  | { type: 'ordered'; items: MarkdownRun[][] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' };

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Parses **bold**, *italic* and `code` spans into runs. */
function parseInline(text: string): MarkdownRun[] {
  const tokens: MarkdownRun[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) tokens.push({ text: text.slice(last, m.index) });
    if (m[2] != null) tokens.push({ text: m[2], bold: true });
    else if (m[3] != null) tokens.push({ text: m[3], italic: true });
    else if (m[4] != null) tokens.push({ text: m[4] });
    last = re.lastIndex;
  }
  if (last < text.length) tokens.push({ text: text.slice(last) });
  return tokens.length ? tokens : [{ text }];
}

/** Splits a GFM table row, tolerating optional leading/trailing pipes. */
function splitRow(line: string): string[] {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|')) l = l.slice(0, -1);
  return l.split('|').map((c) => c.trim());
}

/** True for a GFM table separator row like `| --- | :--: |`. */
function isSeparatorRow(line: string): boolean {
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c));
}

const isHeading = (l: string) => /^(#{1,6})\s+/.test(l);
const isBullet = (l: string) => /^\s*[-*]\s+/.test(l);
const isOrdered = (l: string) => /^\s*\d+\.\s+/.test(l);
const isHr = (l: string) => /^[-*_]{3,}$/.test(l.trim());
const isBlockStart = (l: string) =>
  isHeading(l) || isBullet(l) || isOrdered(l) || isHr(l) || l.trim() === '';

/**
 * Parses AI-generated markdown into a small block AST. Consumed by the HTML
 * preview and the `.docx` exporter so parsing lives once, not twice.
 */
export function parseMarkdown(md: string): MarkdownBlock[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  const isTableStart = (idx: number): boolean =>
    lines[idx].includes('|') && idx + 1 < lines.length && isSeparatorRow(lines[idx + 1]);

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i++;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        content: parseInline(heading[2].trim()),
      });
      i++;
      continue;
    }

    if (isHr(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    if (isBullet(line)) {
      const items: MarkdownRun[][] = [];
      while (i < lines.length && isBullet(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\s*[-*]\s+/, '')));
        i++;
      }
      blocks.push({ type: 'bullet', items });
      continue;
    }

    if (isOrdered(line)) {
      const items: MarkdownRun[][] = [];
      while (i < lines.length && isOrdered(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\s*\d+\.\s+/, '')));
        i++;
      }
      blocks.push({ type: 'ordered', items });
      continue;
    }

    if (isTableStart(i)) {
      const headers = splitRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && !isSeparatorRow(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && !isBlockStart(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'paragraph', content: parseInline(para.join(' ').trim()) });
  }

  return blocks;
}

function runsToHtml(runs: MarkdownRun[]): string {
  return runs
    .map((run) => {
      let html = escapeHtml(run.text);
      if (run.italic) html = `<em>${html}</em>`;
      if (run.bold) html = `<strong>${html}</strong>`;
      return html;
    })
    .join('');
}

/** Renders AI-generated markdown minutes as safe HTML for in-app preview. */
export function markdownToHtml(md: string): string {
  return parseMarkdown(md)
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `<h${Math.min(block.level, 6)}>${runsToHtml(block.content)}</h${Math.min(block.level, 6)}>`;
        case 'paragraph':
          return `<p>${runsToHtml(block.content)}</p>`;
        case 'bullet':
          return `<ul>${block.items.map((it) => `<li>${runsToHtml(it)}</li>`).join('')}</ul>`;
        case 'ordered':
          return `<ol>${block.items.map((it) => `<li>${runsToHtml(it)}</li>`).join('')}</ol>`;
        case 'hr':
          return '<hr />';
        case 'table':
          return (
            `<table><thead><tr>${block.headers
              .map((h) => `<th>${escapeHtml(h)}</th>`)
              .join('')}</tr></thead>` +
            `<tbody>${block.rows
              .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
              .join('')}</tbody></table>`
          );
      }
    })
    .join('\n');
}
