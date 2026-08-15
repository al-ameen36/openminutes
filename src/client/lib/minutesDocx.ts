import JSZip from 'jszip';
import { esc } from '~/shared/format';
import { parseMarkdown, type MarkdownBlock, type MarkdownRun } from './markdown';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
const CT = 'xmlns="http://schemas.openxmlformats.org/package/2006/content-types"';
const CP = 'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"';
const DC = 'xmlns:dc="http://purl.org/dc/elements/1.1/"';
const DCTERMS = 'xmlns:dcterms="http://purl.org/dc/terms/"';
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const PROP = 'xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Builds a real `.docx` from a markdown string (e.g. AI-generated minutes) by
 * mapping the markdown to WordprocessingML runs/paragraphs and reusing the same
 * OOXML packaging as the HTML preview.
 */
export async function buildMarkdownDocxBlob(markdown: string): Promise<Blob> {
  return packageDocx(documentShell(markdownToBody(markdown)));
}

function packageDocx(documentBodyXml: string): Promise<Blob> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes());
  zip.file('_rels/.rels', rootRels());
  zip.file('docProps/core.xml', coreProps());
  zip.file('docProps/app.xml', appProps());
  zip.file('word/document.xml', documentBodyXml);
  zip.file('word/styles.xml', stylesXml());
  zip.file('word/_rels/document.xml.rels', documentRels());
  return zip.generateAsync({ type: 'blob', mimeType: DOCX_MIME });
}

function contentTypes(): string {
  return xml('Types', CT, [
    attr(
      'Default',
      'Extension="rels"',
      'ContentType="application/vnd.openxmlformats-package.relationships+xml"',
    ),
    attr('Default', 'Extension="xml"', 'ContentType="application/xml"'),
    attr(
      'Override',
      'PartName="/word/document.xml"',
      'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"',
    ),
    attr(
      'Override',
      'PartName="/word/styles.xml"',
      'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"',
    ),
  ]);
}

function rootRels(): string {
  return xml('Relationships', NS, [
    attr(
      'Relationship',
      'Id="rId1"',
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"',
      'Target="word/document.xml"',
    ),
  ]);
}

function coreProps(): string {
  const now = new Date().toISOString();
  return xml('cp:coreProperties', [CP, DC, DCTERMS, XSI].join(' '), [
    '<dc:title></dc:title>',
    '<dc:creator>OpenMinutes</dc:creator>',
    `<dcterms:created xsi:type="dcterms:dateTime">${now}</dcterms:created>`,
    `<dcterms:modified xsi:type="dcterms:dateTime">${now}</dcterms:modified>`,
  ]);
}

function appProps(): string {
  return xml('Properties', PROP, [
    '  <Application>OpenMinutes</Application>',
    '  <DocSecurity>0</DocSecurity>',
    '  <ScaleFactor>100</ScaleFactor>',
    '  <SharedDoc>false</SharedDoc>',
    '  <AppVersion>1</AppVersion>',
  ]);
}

function documentRels(): string {
  return xml('Relationships', NS, [
    attr(
      'Relationship',
      'Id="rId1"',
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"',
      'Target="styles.xml"',
    ),
  ]);
}

function stylesXml(): string {
  return xml('w:styles', W, [
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160"/></w:pPr></w:pPrDefault></w:docDefaults>',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"/>',
    `<w:style w:type="paragraph" w:styleId="Title"><w:pPr><w:jc w:val="both"/><w:spacing w:before="240" w:after="60"/><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:pPr></w:style>`,
    `<w:style w:type="paragraph" w:styleId="Heading1"><w:pPr><w:spacing w:before="240" w:after="120"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:pPr></w:style>`,
    `<w:style w:type="paragraph" w:styleId="Heading2"><w:pPr><w:spacing w:before="200" w:after="80"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:pPr></w:style>`,
  ]);
}

function rPrXml(opts: { bold?: boolean; italic?: boolean; size?: number } = {}): string {
  return [
    opts.bold ? '<w:b/>' : '',
    opts.italic ? '<w:i/>' : '',
    opts.size ? `<w:sz w:val="${opts.size * 2}"/>` : '',
  ]
    .filter(Boolean)
    .join('');
}

function pXml(text: string, opts: ParagraphOpts = {}): string {
  const rPr = rPrXml(opts);
  const rPrEl = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  const t = `<w:t xml:space="preserve">${esc(text)}</w:t>`;
  const pPr = pPrXml(opts);
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r>${rPrEl}${t}</w:r></w:p>`;
}

function pPrXml(opts: ParagraphOpts = {}): string {
  const spacingAttrs = [
    opts.spaceBefore != null ? `w:before="${opts.spaceBefore * 20}"` : '',
    opts.spaceAfter != null ? `w:after="${opts.spaceAfter * 20}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const parts = [
    opts.style ? `<w:pStyle w:val="${opts.style}"/>` : '',
    opts.jc ? `<w:jc w:val="${opts.jc}"/>` : '',
    spacingAttrs ? `<w:spacing ${spacingAttrs} />` : '',
  ].filter(Boolean);
  return parts.join('');
}

function tableXml(headers: string[], rows: string[][], colWidth = 2880): string {
  const cellBorders =
    '<w:tcBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/></w:tcBorders>';
  const cell = (content: string, bold = false) =>
    `<w:tc><w:tblCellPr><w:tcW w:w="${colWidth}" w:type="dxa"/>${cellBorders}</w:tblCellPr>${pXml(content, { spaceAfter: 40, bold })}</w:tc>`;

  const gridCols = headers.map(() => `<w:gridCol w:w="${colWidth}"/>`).join('');
  const headerRow = `<w:tr>${headers.map((h) => cell(h, true)).join('')}</w:tr>`;
  const bodyRows = rows.map((row) => `<w:tr>${row.map((c) => cell(c)).join('')}</w:tr>`).join('');

  return `<w:tbl>
  <w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>
  <w:tblGrid>${gridCols}</w:tblGrid>
  ${headerRow}
  ${bodyRows}
</w:tbl>`;
}

function documentShell(parts: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}>
  <w:body>
    ${parts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;
}

function runsXml(runs: MarkdownRun[]): string {
  return runs
    .map((run) => {
      const rPr = rPrXml(run);
      return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(run.text)}</w:t></w:r>`;
    })
    .join('');
}

function pRunsXml(runs: MarkdownRun[], opts: ParagraphOpts = {}): string {
  const pPr = pPrXml(opts);
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runsXml(runs)}</w:p>`;
}

type ParagraphOpts = {
  style?: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  jc?: string;
  spaceBefore?: number;
  spaceAfter?: number;
};

/** Renders a parsed markdown block to WordprocessingML blocks. */
function blockToXml(block: MarkdownBlock): string[] {
  switch (block.type) {
    case 'heading': {
      const styleId = block.level === 1 ? 'Heading1' : 'Heading2';
      return [pRunsXml(block.content, { style: styleId, spaceAfter: 80 })];
    }
    case 'paragraph':
      return [pRunsXml(block.content, { spaceAfter: 80 })];
    case 'bullet':
      return block.items.map((it) => pRunsXml([{ text: '• ' }, ...it], { spaceAfter: 40 }));
    case 'ordered':
      return block.items.map((it, n) =>
        pRunsXml([{ text: `${n + 1}. ` }, ...it], { spaceAfter: 40 }),
      );
    case 'hr':
      return [
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>',
      ];
    case 'table':
      return [
        tableXml(block.headers, block.rows, Math.floor(9020 / Math.max(block.headers.length, 1))),
      ];
  }
}

/** Maps a markdown document to WordprocessingML paragraph/table blocks. */
function markdownToBody(md: string): string[] {
  return parseMarkdown(md).flatMap((block) => blockToXml(block));
}

/** Minimal OOXML XML builder: root element with a namespace and children. */
function xml(tag: string, ns: string, children: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<${tag} ${ns}>
${children.join('\n')}
</${tag}>`;
}

function attr(tag: string, ...pairs: string[]): string {
  return `<${tag} ${pairs.join(' ')}/>`;
}
