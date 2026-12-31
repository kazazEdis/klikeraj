import {useEffect, useRef, type ReactNode} from 'react';
import {useLocale} from './locale';
import Icon from './Icon';

export function reorder<T>(rows: T[], from: number, to: number) {
  const next = [...rows];
  if (from >= 0 && to >= 0) next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
function scroller(element: Element) {
  for (let el = element.parentElement; el; el = el.parentElement) {
    if (
      el.scrollHeight > el.clientHeight &&
      /auto|scroll/.test(getComputedStyle(el).overflowY)
    )
      return el;
  }
  return document.scrollingElement ?? document.documentElement;
}
const rowOf = (el: Element | null | undefined) =>
  el?.closest<HTMLElement>('[data-sort]');
// Rows of one list share a parent and carry their ID in data-sort.
const rows = (row: HTMLElement) =>
  [...(row.parentElement?.children ?? [])].filter(
    (x): x is HTMLElement => x instanceof HTMLElement && !!x.dataset.sort,
  );

// Pointer events cover mouse, pen and touch. Arrow keys do the same move.
export function Handle({
  name,
  move,
  children,
  className = 'grip',
  onClick,
}: {
  name: string;
  move: (from: string, to: string) => void;
  children?: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const {t} = useLocale();
  const stop = useRef<(commit: boolean) => void>();
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(false), []);
  function start(e: React.PointerEvent<HTMLButtonElement>) {
    const row = rowOf(e.currentTarget);
    dragged.current = false;
    if (e.button || !row || stop.current) return;
    const handle = e.currentTarget;
    const id = e.pointerId;
    const area = scroller(row);
    const from = {x: e.clientX, y: e.clientY, top: area.scrollTop};
    let point = {x: e.clientX, y: e.clientY};
    let over: HTMLElement | undefined;
    let frame = 0;
    handle.setPointerCapture(id);
    function draw() {
      const page = area === document.scrollingElement;
      const box = area.getBoundingClientRect();
      const top = page ? 0 : box.top;
      const bottom = page ? innerHeight : box.bottom;
      if (point.y < top + 50) area.scrollTop -= 9;
      else if (point.y > bottom - 50) area.scrollTop += 9;
      row!.style.transform = `translate(${point.x - from.x}px, ${
        point.y - from.y + area.scrollTop - from.top
      }px)`;
      const hit = rowOf(document.elementFromPoint(point.x, point.y));
      const next =
        hit && hit !== row && hit.parentElement === row!.parentElement
          ? hit
          : undefined;
      if (next !== over) {
        over?.removeAttribute('data-over');
        next?.setAttribute('data-over', '');
        over = next;
      }
      frame = requestAnimationFrame(draw);
    }
    function follow(event: PointerEvent) {
      if (event.pointerId !== id) return;
      point = {x: event.clientX, y: event.clientY};
      if (
        !dragged.current &&
        Math.hypot(point.x - from.x, point.y - from.y) > 5
      ) {
        dragged.current = true;
        row!.dataset.dragging = '';
        frame = requestAnimationFrame(draw);
      }
    }
    const drop = (event: PointerEvent) => {
      if (event.pointerId === id) stop.current?.(true);
    };
    const cancel = () => stop.current?.(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragged.current) return;
      // Do not close a surrounding dialog as well.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    stop.current = (commit) => {
      stop.current = undefined;
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', follow);
      handle.removeEventListener('pointerup', drop);
      handle.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      row.style.transform = '';
      delete row.dataset.dragging;
      over?.removeAttribute('data-over');
      if (commit && over) move(row.dataset.sort!, over.dataset.sort!);
    };
    handle.addEventListener('pointermove', follow);
    handle.addEventListener('pointerup', drop);
    handle.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  }
  function step(e: React.KeyboardEvent<HTMLButtonElement>) {
    const back = ['ArrowUp', 'ArrowLeft'].includes(e.key);
    if (!back && !['ArrowDown', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const row = rowOf(e.currentTarget);
    if (!row) return;
    const list = rows(row);
    const target = list[list.indexOf(row) + (back ? -1 : 1)];
    if (!target) return;
    const handle = e.currentTarget;
    move(row.dataset.sort!, target.dataset.sort!);
    // Moving a row in the document drops its focus.
    requestAnimationFrame(() => handle.focus());
  }
  return (
    <button
      type="button"
      className={'handle ' + className}
      aria-label={t('Reorder') + ' ' + name}
      title={t('Drag to reorder, or use the arrow keys')}
      onPointerDown={start}
      onKeyDown={step}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (!dragged.current) onClick?.();
      }}
    >
      {children ?? <Icon name="grip" size={18} />}
    </button>
  );
}
