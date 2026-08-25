import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  PenLine,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

import type { Transcript, TranscriptEdit, TranscriptNote } from '~/shared/types';
import { toParagraphs, type ParagraphWord } from '~/shared/transcriptModel';
import {
  cn,
  formatDayTime,
  formatMs,
  formatRelativeTime,
  speakerDisplayName,
} from '~/client/lib/format';
import { downloadBlob } from '~/client/lib/browser';
import { EditableSpeakerName } from '~/client/components/ui/EditableSpeakerName';

type Match = { paraId: number; start: number; end: number };

/** Words scored below this (0..1) are shown as uncertain. */
const LOW_CONFIDENCE = 0.8;

type CoveredWord = { segment: number; word: number };

type Menu = {
  x: number;
  y: number;
  paraId: number;
  covered: ParagraphWord[];
};

type Editing = {
  paraId: number;
  covered: ParagraphWord[];
};

export function TranscriptView({
  transcript,
  focusRefId,
  onCorrectWords,
  downloadTitle,
  speakerNames,
  onRenameSpeaker,
  readOnly = false,
  transcriptEdits = [],
  notes = [],
  onSaveNotes,
  noteAuthor = null,
}: {
  transcript: Transcript;
  focusRefId: number | null;
  onCorrectWords: (covered: CoveredWord[], text: string) => void;
  downloadTitle?: string;
  speakerNames: Record<string, string>;
  /** Renames a speaker label; omitted for share visitors — renaming stays
   * owner-only even when transcript corrections are allowed. */
  onRenameSpeaker?: (label: string, name: string) => void;
  /** Read-only rendering (share visitors without edit access). */
  readOnly?: boolean;
  /** Who changed the transcript and when, newest first. */
  transcriptEdits?: TranscriptEdit[];
  /** User-added annotations, pinned after the paragraph they follow. */
  notes?: TranscriptNote[];
  /** Persists the full note list; omitted (or readOnly) hides note editing. */
  onSaveNotes?: (notes: TranscriptNote[]) => void;
  /** Account email attributed to new notes; null in guest/legacy mode. */
  noteAuthor?: string | null;
}) {
  const paragraphs = useMemo(() => toParagraphs(transcript.segments), [transcript.segments]);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [composingNote, setComposingNote] = useState<{ paraId: number; text: string } | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const matches = useMemo<Match[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: Match[] = [];
    paragraphs.forEach((p, pi) => {
      const lower = p.text.toLowerCase();
      let from = 0;
      for (;;) {
        const idx = lower.indexOf(q, from);
        if (idx === -1) break;
        out.push({ paraId: pi, start: idx, end: idx + q.length });
        from = idx + q.length;
      }
    });
    return out;
  }, [query, paragraphs]);

  useEffect(() => {
    setCurrent(0);
  }, [query]);

  useEffect(() => {
    if (focusRefId == null) return;
    const target = document.getElementById(`para-${focusRefId}`);
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.classList.add('flash-highlight');
      const t = setTimeout(() => target.classList.remove('flash-highlight'), 1600);
      return () => {
        clearTimeout(t);
        target.classList.remove('flash-highlight');
      };
    }
  }, [focusRefId, paragraphs]);

  useEffect(() => {
    if (matches.length === 0) return;
    const match = matches[Math.min(current, matches.length - 1)];
    const para = document.getElementById(`para-${match.paraId}`);
    para?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [current, matches]);

  useEffect(() => {
    const dismiss = () => {
      setMenu(null);
      setEditing(null);
    };
    window.addEventListener('scroll', dismiss, true);
    return () => window.removeEventListener('scroll', dismiss, true);
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyOpen]);

  const goNext = () => setCurrent((c) => (c + 1) % Math.max(1, matches.length));
  const goPrev = () => setCurrent((c) => (c - 1 + matches.length) % Math.max(1, matches.length));

  const syncMenu = () => {
    if (editing) return;
    const paraEl = paragraphElFromSelection();
    if (!paraEl) {
      setMenu(null);
      return;
    }
    const offsets = selectionOffsets(paraEl);
    const paraId = Number(paraEl.dataset.para);
    const paragraph = paragraphs[paraId];
    if (!offsets || !paragraph) {
      setMenu(null);
      return;
    }
    const indices = wordsInRange(paragraph.words, offsets.start, offsets.end);
    if (indices.length === 0) {
      setMenu(null);
      return;
    }
    const covered = indices.map((i) => paragraph.words[i]);
    const rect = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setMenu(null);
      return;
    }
    setMenu({
      x: rect.left + rect.width / 2,
      y: rect.top,
      paraId,
      covered,
    });
  };

  const openEditor = () => {
    if (!menu) return;
    setEditing({ paraId: menu.paraId, covered: menu.covered });
    setMenu(null);
  };

  const saveEdit = (text: string) => {
    if (!editing) return;
    const value = text.trim();
    if (value && value !== editing.covered.map((w) => w.text).join(' ')) {
      onCorrectWords(
        editing.covered.map((w) => ({ segment: w.segmentIndex, word: w.wordIndex })),
        value,
      );
    }
    setEditing(null);
  };

  const cancelEdit = () => setEditing(null);

  const notesForParagraph = (paraId: number): TranscriptNote[] =>
    notes.filter((n) => n.paraId === paraId).sort((a, b) => a.at.localeCompare(b.at));

  const addNote = (paraId: number, text: string) => {
    if (!onSaveNotes) return;
    const value = text.trim();
    if (!value) return;
    onSaveNotes([
      ...notes,
      {
        id: globalThis.crypto.randomUUID(),
        paraId,
        text: value,
        by: noteAuthor,
        at: new Date().toISOString(),
      },
    ]);
  };

  const updateNote = (id: string, text: string) => {
    if (!onSaveNotes) return;
    const value = text.trim();
    if (!value) return;
    onSaveNotes(notes.map((n) => (n.id === id ? { ...n, text: value } : n)));
  };

  const deleteNote = (id: string) => {
    if (!onSaveNotes) return;
    onSaveNotes(notes.filter((n) => n.id !== id));
  };

  const speakerNameOf = (speaker: string | null) =>
    speaker ? speakerDisplayName(speaker, speakerNames, null) : 'Speaker 1';

  const downloadTxt = () => {
    const text = paragraphs
      .map((p) => {
        const stamp = formatMs(p.startMs);
        const label = `${speakerNameOf(p.speaker)} `;
        const block = [`${stamp}  ${label}${p.text}`];
        for (const note of notesForParagraph(p.id)) {
          block.push(`\n[Note] ${note.text}`);
        }
        return block.join('\n');
      })
      .join('\n\n');
    const blob = new Blob([`${transcriptHeader()}\n\n${text}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    downloadBlob(`${(downloadTitle ?? transcript.id ?? 'transcript').slice(0, 8)}.txt`, blob);
  };

  function transcriptHeader() {
    const stamp = paragraphs.length
      ? `${formatMs(paragraphs[0].startMs)} – ${formatMs(paragraphs[paragraphs.length - 1].endMs)}`
      : '';
    return `OpenMinutes transcript\n${stamp}\n${transcript.source}`;
  }

  return (
    <div
      ref={containerRef}
      className="mx-auto max-w-md"
      onMouseUp={readOnly ? undefined : syncMenu}
      onKeyUp={readOnly ? undefined : syncMenu}
    >
      {/* Search Bar */}
      <div className="sticky top-0 z-10 -mx-1 mb-6 rounded-2xl border border-white/10 bg-[#090A0F]/90 p-3 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the transcript…"
              aria-label="Search the transcript"
              data-tour="transcript-search"
              className="w-full rounded-xl border border-white/10 bg-white/[0.05] py-2 pl-10 pr-3 text-sm text-white placeholder-slate-500 backdrop-blur-xl outline-none transition-colors focus:border-rose-500/50"
            />
          </div>
          {query && (
            <div className="flex items-center gap-1" aria-live="polite">
              <span className="px-2 text-xs tabular-nums text-slate-400">
                {matches.length === 0 ? 'No matches' : `${current + 1} / ${matches.length}`}
              </span>
              <button
                type="button"
                onClick={goPrev}
                disabled={matches.length === 0}
                className="grid size-9 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-40"
                aria-label="Previous match"
              >
                <ChevronUp className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={matches.length === 0}
                className="grid size-9 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-40"
                aria-label="Next match"
              >
                <ChevronDown className="size-4" aria-hidden />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={downloadTxt}
            data-tour="transcript-download"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-sm font-medium text-white backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.08]"
            aria-label="Download transcript as text"
            title="Download as .txt"
          >
            <Download className="size-4" aria-hidden />
            Download
          </button>
        </div>
        {!readOnly && (
          <p data-tour="transcript-edit" className="mt-2 pl-2 text-xs text-slate-500">
            Select any text to correct it in place — corrections appear in{' '}
            <span className="font-medium text-emerald-400">green</span>.
          </p>
        )}
        {transcriptEdits.length > 0 && (
          <div className="relative mt-2 pl-2" data-tour="transcript-history">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <PenLine className="size-3.5 text-slate-500" aria-hidden />
                Edited by{' '}
                <span className="font-medium text-white">{transcriptEdits[0].by ?? 'Guest'}</span> ·{' '}
                {formatRelativeTime(transcriptEdits[0].at)}
              </span>
              <button
                type="button"
                onClick={() => setHistoryOpen((open) => !open)}
                aria-expanded={historyOpen}
                aria-haspopup="true"
                aria-label="Transcript edit history"
                className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 font-medium text-slate-300 backdrop-blur-xl transition-colors hover:bg-white/10 hover:text-white"
              >
                {transcriptEdits.length} {transcriptEdits.length === 1 ? 'edit' : 'edits'}
                <ChevronDown
                  className={cn('size-3 transition-transform', historyOpen && 'rotate-180')}
                  aria-hidden
                />
              </button>
            </div>

            {historyOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close edit history"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setHistoryOpen(false)}
                />
                <div
                  role="dialog"
                  aria-label="Transcript edit history"
                  className="absolute left-0 top-full z-50 mt-2 w-80 max-w-full rounded-2xl border border-white/10 bg-slate-900/95 p-1.5 shadow-2xl backdrop-blur-2xl"
                >
                  <p className="px-2.5 py-1.5 font-manrope text-[11px] font-bold uppercase tracking-widest text-slate-400">
                    Edit history
                  </p>
                  <ul className="max-h-56 overflow-y-auto">
                    {transcriptEdits.map((e, i) => (
                      <li
                        key={`${e.at}-${i}`}
                        className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-white">{e.by ?? 'Guest'}</span>
                        <time className="shrink-0 tabular-nums text-slate-500">
                          {formatDayTime(e.at)}
                        </time>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Empty State */}
      {transcript.segments.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center">
          <p className="font-manrope text-xl font-medium text-white">No speech detected</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
            Transcription returned an empty transcript for this recording. The audio may have
            contained no audible speech.
          </p>
        </div>
      )}

      {/* Transcript Paragraphs */}
      <div className="space-y-8">
        {paragraphs.map((p) => {
          const isFocused = focusRefId === p.id;
          const notesHere = notesForParagraph(p.id);
          return (
            <section key={p.id} data-tour="transcript-note" className="group relative space-y-3">
              {!readOnly && onSaveNotes && composingNote?.paraId !== p.id && (
                <button
                  type="button"
                  onClick={() => setComposingNote({ paraId: p.id, text: '' })}
                  aria-label={`Add a note after ${speakerNameOf(p.speaker)}`}
                  title="Add a note"
                  className="absolute -left-9 top-1 grid size-7 place-items-center rounded-xl border border-white/10 bg-slate-900/80 text-slate-400 opacity-0 shadow-lg backdrop-blur-xl transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:border-amber-500/30 hover:bg-amber-500/10 hover:text-amber-400"
                >
                  <Plus className="size-4" aria-hidden />
                </button>
              )}
              <article
                id={`para-${p.id}`}
                className={cn('rounded-2xl transition-shadow', isFocused && 'shadow-glow')}
              >
                <div data-tour="transcript-speaker" className="mb-1.5 flex items-center gap-3">
                  <time className="text-xs tabular-nums text-slate-500">{formatMs(p.startMs)}</time>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-xs font-medium text-slate-400">
                    {p.speaker ? (
                      <EditableSpeakerName
                        name={speakerNameOf(p.speaker)}
                        onSave={(name) => onRenameSpeaker?.(p.speaker!, name)}
                        readOnly={readOnly || !onRenameSpeaker}
                      />
                    ) : (
                      'Speaker 1'
                    )}
                  </span>
                </div>
                <p
                  data-para={p.id}
                  className="text-[17px] font-medium leading-relaxed text-slate-100"
                >
                  {renderWords(p.words, p.text, query, p.id, editing, saveEdit, cancelEdit)}
                </p>
              </article>

              {notesHere.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  readOnly={readOnly || !onSaveNotes}
                  editing={editingNoteId === note.id}
                  draft={editingNoteText}
                  onStartEdit={() => {
                    setEditingNoteId(note.id);
                    setEditingNoteText(note.text);
                  }}
                  onCancelEdit={() => setEditingNoteId(null)}
                  onCommitEdit={(text) => {
                    updateNote(note.id, text);
                    setEditingNoteId(null);
                  }}
                  onDraftChange={setEditingNoteText}
                  onDelete={() => deleteNote(note.id)}
                />
              ))}

              {!readOnly && onSaveNotes && composingNote?.paraId === p.id && (
                <NoteComposer
                  initial={composingNote.text}
                  onCancel={() => setComposingNote(null)}
                  onCommit={(text) => {
                    addNote(p.id, text);
                    setComposingNote(null);
                  }}
                />
              )}
            </section>
          );
        })}
      </div>

      {/* Context Menu */}
      {menu && (
        <div
          role="menu"
          className="fixed z-50 -translate-x-1/2 rounded-2xl border border-white/10 bg-slate-900/95 p-1 shadow-2xl backdrop-blur-2xl"
          style={{ left: clampX(menu.x), top: menu.y - 10 }}
          onMouseDown={(e) => e.preventDefault()}
          onMouseUp={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={openEditor}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/5"
          >
            Edit
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Inline Editor ────────────────────────────────────────────────────────── */

function InlineEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = initial;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [initial]);

  const commit = () => {
    if (done.current) return;
    done.current = true;
    onSave(ref.current?.textContent ?? '');
  };
  const cancel = () => {
    if (done.current) return;
    done.current = true;
    onCancel();
  };

  return (
    <span
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label="Correct selected text"
      spellCheck={false}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
        }
      }}
      onBlur={commit}
      className="inline-block min-w-[2ch] whitespace-pre-wrap border-b border-amber-400 bg-amber-400/15 px-0.5 text-[17px] leading-relaxed text-white outline-none"
    />
  );
}

/* ── Note Card ────────────────────────────────────────────────────────────── */

function NoteCard({
  note,
  readOnly,
  editing,
  draft,
  onStartEdit,
  onCancelEdit,
  onCommitEdit,
  onDraftChange,
  onDelete,
}: {
  note: TranscriptNote;
  readOnly: boolean;
  editing: boolean;
  draft: string;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onCommitEdit: (text: string) => void;
  onDraftChange: (text: string) => void;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 backdrop-blur-xl">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-manrope text-[11px] font-bold uppercase tracking-widest text-amber-400">
          <PenLine className="size-3.5" aria-hidden />
          Note
        </span>
        {!readOnly && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onStartEdit}
              aria-label="Edit note"
              title="Edit note"
              className="grid size-7 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              <PenLine className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label="Delete note"
              title="Delete note"
              className="grid size-7 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <NoteEditor
          initial={note.text}
          draft={draft}
          onDraftChange={onDraftChange}
          onCancel={onCancelEdit}
          onCommit={onCommitEdit}
        />
      ) : (
        <>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-white">{note.text}</p>
          {note.by && (
            <p className="mt-1.5 text-xs text-slate-500">
              <span className="font-medium text-slate-300">{note.by}</span> ·{' '}
              {formatRelativeTime(note.at)}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/* ── Note Composer ─────────────────────────────────────────────────────────── */

function NoteComposer({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <NoteEditor
      initial={initial}
      draft={draft}
      onDraftChange={setDraft}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
}

/* ── Note Editor ──────────────────────────────────────────────────────────── */

function NoteEditor({
  initial,
  draft,
  onDraftChange,
  onCommit,
  onCancel,
}: {
  initial: string;
  draft: string;
  onDraftChange: (text: string) => void;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (initial) {
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 backdrop-blur-xl">
      <textarea
        ref={ref}
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onCommit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder="Write a note about this section…"
        aria-label="Note text"
        rows={3}
        className="w-full resize-none bg-transparent px-4 pb-0 pt-3 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:outline-none"
      />
      <div className="flex items-center justify-end gap-1.5 px-3 pb-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="size-3.5" aria-hidden />
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onCommit(draft)}
          disabled={!draft.trim()}
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-amber-400 to-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-900 transition-all duration-300 hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check className="size-3.5" aria-hidden />
          Save note
        </button>
      </div>
    </div>
  );
}

/* ── Word Rendering ───────────────────────────────────────────────────────── */

function renderWords(
  words: ParagraphWord[],
  text: string,
  query: string,
  paraId: number,
  editing: Editing | null,
  onSave: (text: string) => void,
  onCancel: () => void,
): React.ReactNode {
  const marked = markedRanges(text, query);
  const nodes: React.ReactNode[] = [];
  let pos = 0;

  const coveredHere = editing?.paraId === paraId;
  const coveredSet = coveredHere
    ? new Set(editing!.covered.map((w) => `${w.segmentIndex}:${w.wordIndex}`))
    : null;
  let editorAt = -1;
  if (coveredSet) {
    words.forEach((w, i) => {
      if (coveredSet.has(`${w.segmentIndex}:${w.wordIndex}`)) {
        if (editorAt === -1) editorAt = i;
      }
    });
  }

  let needSpace = false;
  words.forEach((word, i) => {
    const isCovered = coveredSet?.has(`${word.segmentIndex}:${word.wordIndex}`);

    if (i === editorAt) {
      if (needSpace) nodes.push(' ');
      nodes.push(
        <InlineEditor
          key={`edit-${paraId}`}
          initial={editing!.covered.map((w) => w.text).join(' ')}
          onSave={onSave}
          onCancel={onCancel}
        />,
      );
      needSpace = true;
    } else if (!isCovered) {
      const punct = word.punctuation ?? '';
      const low = word.confidence != null && word.confidence < LOW_CONFIDENCE;
      const corrected = Boolean(word.corrected);
      const isMarked = marked !== null && marked.slice(pos, pos + word.text.length).some(Boolean);
      const title = corrected
        ? 'Corrected'
        : low && word.confidence != null
          ? `Confidence ${Math.round(word.confidence * 100)}%`
          : undefined;
      if (needSpace) nodes.push(' ');
      nodes.push(
        <span
          key={`${paraId}-${i}`}
          title={title}
          className={cn(
            isMarked && 'bg-amber-400/30',
            low ? 'text-orange-400' : isMarked && 'text-white',
            corrected && 'text-emerald-400',
            corrected && !isMarked && 'underline decoration-emerald-400/60 underline-offset-2',
            low && !isMarked && 'underline decoration-orange-400/60 underline-offset-2',
          )}
        >
          {word.text}
          {punct}
        </span>,
      );
      needSpace = true;
    }

    if (i < words.length - 1) {
      pos += word.text.length + (word.punctuation ?? '').length + 1;
    }
  });
  return nodes;
}

/* ── Utility Functions ─────────────────────────────────────────────────────── */

/** The closest transcript paragraph the current selection lives in. */
function paragraphElFromSelection(): HTMLElement | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const el = node instanceof Element ? node : node.parentElement;
  return (el?.closest('[data-para]') as HTMLElement | null) ?? null;
}

/** Character offsets of the selection within the paragraph's text. */
function selectionOffsets(el: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
    return null;
  }
  const start = charOffset(el, range.startContainer, range.startOffset);
  const end = charOffset(el, range.endContainer, range.endOffset);
  if (start == null || end == null || end <= start) return null;
  return { start, end };
}

function charOffset(el: HTMLElement, container: Node, offset: number): number | null {
  const walker = document.createNodeIterator(el, NodeFilter.SHOW_TEXT);
  let acc = 0;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node === container) {
      return acc + Math.min(offset, (node.textContent ?? '').length);
    }
    acc += (node.textContent ?? '').length;
  }
  return null;
}

/** Indices of words whose character range overlaps [start, end). */
function wordsInRange(words: ParagraphWord[], start: number, end: number): number[] {
  const out: number[] = [];
  let pos = 0;
  words.forEach((w, i) => {
    const wEnd = pos + w.text.length + (w.punctuation ?? '').length;
    if (wEnd > start && pos < end) out.push(i);
    pos = wEnd + 1;
  });
  return out;
}

function clampX(x: number, width = 160): number {
  return Math.max(8, Math.min(x, window.innerWidth - width - 8));
}

/** true at every character of `text` covered by a query match, or null. */
function markedRanges(text: string, query: string): boolean[] | null {
  const q = query.trim();
  if (!q) return null;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const marked = Array<boolean>(text.length).fill(false);
  let from = 0;
  for (;;) {
    const idx = lower.indexOf(needle, from);
    if (idx === -1) break;
    for (let i = idx; i < idx + needle.length; i++) marked[i] = true;
    from = idx + needle.length;
  }
  return marked;
}
