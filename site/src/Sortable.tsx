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

const gap = (a: DOMRect, b: DOMRect) =>
  Math.hypot(
    a.x + a.width / 2 - b.x - b.width / 2,
    a.y + a.height / 2 - b.y - b.height / 2,
  );
// These keep their own press behavior. Holding plus or minus repeats.
const busy = 'input, select, textarea, a, .handle, .plus, .minus';

// Pointer events cover mouse, pen and touch. Arrow keys do the same move.
// With whole, a mouse can drag any part of the row. Touch needs the handle,
// because a swipe over the row scrolls the page.
export function Handle({
  name,
  move,
  children,
  className = 'grip',
  whole,
  onClick,
}: {
  name: string;
  move: (from: string, to: string) => void;
  children?: ReactNode;
  className?: string;
  whole?: boolean;
  onClick?: () => void;
}) {
  const {t} = useLocale();
  const button = useRef<HTMLButtonElement>(null);
  const stop = useRef<(commit: boolean) => void>();
  const latest = useRef(move);
  latest.current = move;
  useEffect(() => () => stop.current?.(false), []);
  useEffect(() => {
    const row = rowOf(button.current);
    if (!whole || !row) return;
    const press = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !(e.target as Element).closest(busy))
        start(e, row);
    };
    row.addEventListener('pointerdown', press);
    return () => row.removeEventListener('pointerdown', press);
  }, [whole]);
  function start(
    e: Pick<PointerEvent, 'button' | 'pointerId' | 'clientX' | 'clientY'>,
    row?: HTMLElement | null,
  ) {
    if (e.button || !row || stop.current) return;
    const id = e.pointerId;
    const area = scroller(row);
    const from = {x: e.clientX, y: e.clientY, top: area.scrollTop};
    let point = {x: e.clientX, y: e.clientY};
    let dragged = false;
    let over: HTMLElement | undefined;
    let frame = 0;
    // The row under the pointer, or else the place the moved row is closest to.
    function target() {
      const hit = rowOf(document.elementFromPoint(point.x, point.y));
      if (hit && hit !== row && hit.parentElement === row!.parentElement)
        return hit;
      const box = row!.getBoundingClientRect();
      row!.style.transform = '';
      const home = row!.getBoundingClientRect();
      let best: HTMLElement | undefined;
      let distance = gap(box, home);
      for (const x of rows(row!)) {
        const far = x === row ? Infinity : gap(box, x.getBoundingClientRect());
        if (far < distance) [best, distance] = [x, far];
      }
      return best;
    }
    function draw() {
      const page = area === document.scrollingElement;
      const box = area.getBoundingClientRect();
      const top = page ? 0 : box.top;
      const bottom = page ? innerHeight : box.bottom;
      if (point.y < top + 50) area.scrollTop -= 9;
      else if (point.y > bottom - 50) area.scrollTop += 9;
      const next = target();
      row!.style.transform = `translate(${point.x - from.x}px, ${
        point.y - from.y + area.scrollTop - from.top
      }px)`;
      if (next !== over) {
        over?.removeAttribute('data-over');
        next?.setAttribute('data-over', '');
        over = next;
      }
    }
    function animate() {
      draw();
      frame = requestAnimationFrame(animate);
    }
    function follow(event: PointerEvent) {
      if (event.pointerId !== id) return;
      point = {x: event.clientX, y: event.clientY};
      if (!dragged && Math.hypot(point.x - from.x, point.y - from.y) > 5) {
        dragged = true;
        // Capturing only now lets a plain press still click its button.
        row!.setPointerCapture?.(id);
        row!.dataset.dragging = '';
        frame = requestAnimationFrame(animate);
      }
    }
    const drop = (event: PointerEvent) => {
      if (event.pointerId !== id) return;
      follow(event);
      if (dragged) {
        // A fast drop can come before the next frame. Two passes place the row
        // at the final point and then look for its target.
        draw();
        draw();
        // The click that ends a drag must not press what was dragged.
        const mute = (click: MouseEvent) => {
          click.preventDefault();
          click.stopPropagation();
        };
        window.addEventListener('click', mute, true);
        setTimeout(() => window.removeEventListener('click', mute, true));
      }
      stop.current?.(true);
    };
    const cancel = () => stop.current?.(false);
    const still = (event: Event) => event.preventDefault();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragged) return;
      // Do not close a surrounding dialog as well.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    stop.current = (commit) => {
      stop.current = undefined;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', escape, true);
      row.removeEventListener('dragstart', still);
      row.style.transform = '';
      delete row.dataset.dragging;
      over?.removeAttribute('data-over');
      if (commit && over) latest.current(row.dataset.sort!, over.dataset.sort!);
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape, true);
    row.addEventListener('dragstart', still);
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
      ref={button}
      onPointerDown={(e) => start(e, rowOf(e.currentTarget))}
      onKeyDown={step}
      onContextMenu={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children ?? <Icon name="grip" size={18} />}
    </button>
  );
}
