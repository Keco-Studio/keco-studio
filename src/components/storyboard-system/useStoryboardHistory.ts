'use client';

import { useState } from 'react';

export function useStoryboardHistory<T>(initial: T, limit = 50) {
  const [history, setHistory] = useState<{ past: T[]; present: T; future: T[] }>({
    past: [],
    present: initial,
    future: [],
  });

  const change = (next: T | ((current: T) => T)) => {
    setHistory((current) => {
      const value = typeof next === 'function'
        ? (next as (current: T) => T)(current.present)
        : next;
      if (Object.is(value, current.present)) return current;
      return {
        past: [...current.past, current.present].slice(-limit),
        present: value,
        future: [],
      };
    });
  };

  const replace = (present: T) => setHistory({ past: [], present, future: [] });
  const rebase = (transform: (value: T) => T) => setHistory((current) => ({
    past: current.past.map(transform),
    present: transform(current.present),
    future: current.future.map(transform),
  }));
  const undo = () => setHistory((current) => {
    const previous = current.past.at(-1);
    if (!previous) return current;
    return {
      past: current.past.slice(0, -1),
      present: previous,
      future: [current.present, ...current.future],
    };
  });
  const redo = () => setHistory((current) => {
    const next = current.future[0];
    if (!next) return current;
    return {
      past: [...current.past, current.present].slice(-limit),
      present: next,
      future: current.future.slice(1),
    };
  });

  return {
    value: history.present,
    change,
    replace,
    rebase,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
