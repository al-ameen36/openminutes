import { useId } from 'react';
import { Check, Edit2, X } from 'lucide-react';
import { useInlineEdit } from '~/client/hooks/useInlineEdit';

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
  const { editing: isEditing, value, setValue, inputRef, begin, finish } = useInlineEdit();
  const titleId = useId();
  const errorId = useId();

  const startEditing = () => begin(title ?? '');

  const commit = () => {
    finish(() => {
      const trimmed = value.trim();
      if (trimmed) onSave(trimmed);
    });
  };

  const cancel = () => finish();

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
    <p id={errorId} className="mt-2 text-sm text-rose-400" role="alert">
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
            className={`flex-1 rounded-xl border bg-white/[0.05] px-3 py-1.5 font-manrope text-lg font-medium text-white placeholder:text-slate-500 outline-none ring-2 backdrop-blur-xl ${
              error
                ? 'border-rose-500/60 ring-rose-500/40 focus:ring-rose-500/60'
                : 'border-amber-500/60 ring-amber-500/40 focus:ring-amber-500/60'
            }`}
          />
          <button
            type="button"
            onClick={commit}
            className="grid size-7 place-items-center rounded-xl text-emerald-400 transition-colors hover:bg-white/5 hover:text-emerald-300"
            aria-label="Save title"
            title="Save"
          >
            <Check className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={cancel}
            className="grid size-7 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-300"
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
        className={`font-manrope text-3xl font-bold leading-tight tracking-tight sm:text-5xl ${
          isPlaceholder ? 'text-slate-500' : 'text-white'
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
          className={`font-manrope text-3xl font-bold leading-tight tracking-tight sm:text-5xl ${
            isPlaceholder ? 'text-slate-500' : 'text-white'
          }`}
        >
          {displayTitle}
        </h1>
        <Edit2
          className="size-4 text-slate-500 opacity-0 transition-opacity group-hover:opacity-100"
          aria-hidden
        />
      </div>
      {errorMessage}
    </div>
  );
}
