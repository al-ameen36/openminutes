import { useEffect, useRef, useState } from 'react';
import { Check, Edit2, X } from 'lucide-react';

/**
 * A compact click-to-edit speaker name. The displayed name is the resolved
 * value (user override → auto-detected → "Speaker N"); editing calls onSave
 * with the new single name so the parent can persist it against the label.
 */
export function EditableSpeakerName({
  name,
  onSave,
  readOnly = false,
}: {
  name: string;
  onSave: (name: string) => void;
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const startEditing = () => {
    done.current = false;
    setValue(name);
    setEditing(true);
  };

  const commit = () => {
    if (done.current) return;
    done.current = true;
    const trimmed = value.trim();
    if (trimmed && trimmed !== name) onSave(trimmed);
    setEditing(false);
  };

  const cancel = () => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
  };

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
          onBlur={commit}
          maxLength={60}
          aria-label="Rename speaker"
          className="w-24 rounded-md border border-honey-400/60 bg-ink-950 px-1.5 py-0.5 text-xs font-medium text-white placeholder:text-desk-500 outline-none ring-2 ring-honey-400/40"
        />
        <button
          type="button"
          onClick={commit}
          className="grid size-5 place-items-center rounded-full text-leaf-400 transition-colors hover:bg-white/10 hover:text-leaf-300"
          aria-label="Save speaker name"
          title="Save"
        >
          <Check className="size-3" aria-hidden />
        </button>
        <button
          type="button"
          onClick={cancel}
          className="grid size-5 place-items-center rounded-full text-desk-400 transition-colors hover:bg-white/10 hover:text-desk-300"
          aria-label="Cancel rename"
          title="Cancel"
        >
          <X className="size-3" aria-hidden />
        </button>
      </span>
    );
  }

  if (readOnly) {
    return <span>{name}</span>;
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      className="group inline-flex cursor-pointer items-center gap-1.5"
      title="Rename speaker"
    >
      <span>{name}</span>
      <Edit2
        className="size-3 text-desk-500 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        aria-hidden
      />
    </button>
  );
}
