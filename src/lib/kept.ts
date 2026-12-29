import { useCallback, useState } from "react";
import { create } from "zustand";

/** State of a page that outlives the page: it is still there when the user comes back. Not saved. */
const store = create<Record<string, unknown>>(() => ({}));

type Next<T> = T | ((prev: T) => T);

export function keep<T>(key: string, next: Next<T>, initial?: T) {
  store.setState((s) => {
    const prev = (key in s ? s[key] : initial) as T;
    return { [key]: typeof next === "function" ? (next as (p: T) => T)(prev) : next };
  });
}

export function useKept<T>(key: string, initial: T | (() => T)): [T, (next: Next<T>) => void] {
  const [first] = useState(initial);
  const value = store((s) => (key in s ? (s[key] as T) : first));
  return [value, useCallback((next: Next<T>) => keep(key, next, first), [key, first])];
}
