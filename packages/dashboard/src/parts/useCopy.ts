/**
 * Copies `value` to the clipboard on `copy()`; `done` is true for 1.5 s after. A refused clipboard
 * copies nothing and leaves `done` false.
 */
import React from 'react';

export function useCopy(value: string): [done: boolean, copy: () => Promise<void>] {
  const [done, setDone] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      /* clipboard refused: nothing copied */
    }
  };
  return [done, copy];
}
