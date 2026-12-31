import {useEffect, useRef} from 'react';

interface Guard {
  check: () => boolean;
  url: string;
  state: unknown;
}
let guard: Guard | undefined;
// Navigation asks here before it unmounts a form with typed values.
export const canLeave = () => !guard || guard.check();
// Sync waits while a form is open.
export const editing = () => !!guard;
// A declined Back has already changed the address. Put the form's one back.
export function stay() {
  if (guard) history.pushState(guard.state, '', guard.url);
}
export function useUnsaved(open: boolean, question: string) {
  const dirty = useRef(false);
  const text = useRef(question);
  text.current = question;
  const own = useRef<Guard>();
  function confirmLeave() {
    if (dirty.current && !window.confirm(text.current)) return false;
    dirty.current = false;
    return true;
  }
  function mark() {
    dirty.current = true;
    if (own.current) {
      own.current.url = location.href;
      own.current.state = history.state;
    }
  }
  useEffect(() => {
    dirty.current = false;
    if (!open) return;
    const current: Guard = {
      check: confirmLeave,
      url: location.href,
      state: history.state,
    };
    own.current = guard = current;
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (guard === current) guard = undefined;
    };
  }, [open]);
  return {mark, confirmLeave};
}
