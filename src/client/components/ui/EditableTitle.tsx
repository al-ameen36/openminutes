import { useEffect, useId, useRef, useState } from 'react';
import { Check, Edit2, X } from 'lucide-react';

export function EditableTitle({
  title,
  onSave,
  placeholder = 'Enter a title…',
  error = null,
  readOnly = false,
}: {
  title: string | null;
  onSave: (title: string) => void;
  placeholder?: string;
  error?: string | null;
  readOnly?: boolean;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [value, setValue] = useState(title ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const startEditing = () => {
    done.current = false;
    if (title !== null) {
      setValue(title);
    }
    setIsEditing(true);
  };

  const commit = () => {
    if (done.current) return;
    done.current = true;
    const trimmed = value.trim();
    if (trimmed) {
      onSave(trimmed);
    }
    setIsEditing(false);
  };

  const cancel = () => {
    if (done.current) return;
    done.current = true;
    setValue(title ?? '');
    setIsEditing(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  const displayTitle = title && title.trim() ? title : placeholder;
  const isPlaceholder = !title || !title.trim();

  const errorMessage = error ? (
    <p id={errorId} className="mt-2 text-sm text-berry-400" role="alert">
      {error}
    </p>
  ) : null;

  if (isEditing) {
    return (
      <div>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            id={titleId}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={commit}
            placeholder={placeholder}
            maxLength={120}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className={`flex-1 rounded-lg border bg-ink-950 px-3 py-1.5 font-display text-lg font-medium text-white placeholder:text-desk-500 outline-none ring-2 ${
              error
                ? 'border-berry-400/60 ring-berry-400/40 focus:ring-berry-400/60'
                : 'border-honey-400/60 ring-honey-400/40 focus:ring-honey-400/60'
            }`}
          />
          <button
            type="button"
            onClick={commit}
            className="grid size-7 place-items-center rounded-full text-leaf-400 transition-colors hover:bg-white/5 hover:text-leaf-300"
            aria-label="Save title"
            title="Save"
          >
            <Check className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={cancel}
            className="grid size-7 place-items-center rounded-full text-desk-400 transition-colors hover:bg-white/5 hover:text-desk-300"
            aria-label="Cancel editing title"
            title="Cancel"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {errorMessage}
      </div>
    );
  }

  if (readOnly) {
    return (
      <h1
        id={titleId}
        className={`font-display text-3xl font-medium leading-tight tracking-tight sm:text-5xl ${
          isPlaceholder ? 'text-desk-400' : 'text-white'
        }`}
      >
        {displayTitle}
      </h1>
    );
  }

  return (
    <div>
      <div
        onClick={startEditing}
        className="group inline-flex cursor-pointer items-center gap-2"
        role="button"
        tabIndex={0}
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            startEditing();
          }
        }}
        title="Click to rename"
      >
        <h1
          id={titleId}
          className={`font-display text-3xl font-medium leading-tight tracking-tight sm:text-5xl ${
            isPlaceholder ? 'text-desk-400' : 'text-white'
          }`}
        >
          {displayTitle}
        </h1>
        <Edit2
          className="size-4 text-desk-500 opacity-0 transition-opacity group-hover:opacity-100"
          aria-hidden
        />
      </div>
      {errorMessage}
    </div>
  );
}
