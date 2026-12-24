'use client';

import { useState } from 'react';

/** Ticks or clears every row on this page. */
export function SelectAll() {
  return (
    <label className="select-all">
      <input
        type="checkbox"
        onChange={(e) => {
          e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[name=id]').forEach((box) => {
            box.checked = e.currentTarget.checked;
          });
        }}
      />
      Select this page
    </label>
  );
}

export function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      <span aria-live="polite">{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
