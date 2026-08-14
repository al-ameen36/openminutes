import { useEffect, useRef, useState } from 'react';

/**
 * State machinery for click-to-edit text (title, speaker name): an editing
 * flag, a draft value, autofocus/select when editing starts, and a one-shot
 * guard so Enter-then-blur can't double-commit.
 */
export function useInlineEdit() {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  /** Enters edit mode, seeding the draft with the current value. */
  const begin = (current: string) => {
    done.current = false;
    setValue(current);
    setEditing(true);
  };

  /** Exits edit mode exactly once; runs the callback (e.g. a save) first. */
  const finish = (after?: () => void) => {
    if (done.current) return;
    done.current = true;
    after?.();
    setEditing(false);
  };

  return { editing, value, setValue, inputRef, begin, finish };
}
