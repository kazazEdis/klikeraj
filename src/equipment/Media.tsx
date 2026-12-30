import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {useLocale} from '../locale';
import {readPhoto} from './storage';

export const TeamMode = createContext(false);
export function Photo({id, label}: {id: string; label: string}) {
  const {t} = useLocale();
  const shared = useContext(TeamMode);
  const [src, set] = useState<string>();
  const [zoom, enlarge] = useState(false);
  useEffect(() => {
    if (shared) return;
    let active = true;
    readPhoto(id)
      .then((url) => {
        if (active) set(url ?? '');
      })
      .catch(() => set(''));
    return () => {
      active = false;
    };
  }, [id, shared]);
  if (shared)
    return (
      <a
        rel="noreferrer"
        target="_blank"
        href={
          'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'
        }
      >
        {label} · {t('Open in Drive')} ↗
      </a>
    );
  if (!src)
    return <small>{t(src === '' ? 'Photo unavailable' : 'Loading…')}</small>;
  return (
    <>
      <button
        type="button"
        className="inspect-photo"
        aria-label={t('Zoom photo')}
        onClick={() => enlarge(true)}
      >
        <img alt={label} src={src} />
      </button>
      <a href={src} download={id + '.jpg'}>
        {t('Download photo')}
      </a>
      {zoom && (
        <dialog
          className="zoom"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.stopPropagation();
            enlarge(false);
          }}
        >
          <button onClick={() => enlarge(false)} type="button">
            {t('Close')}
          </button>
          <div>
            <img src={src} alt={label} />
          </div>
        </dialog>
      )}
    </>
  );
}

export function Signature({change}: {change: (image: string) => void}) {
  const {t} = useLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  const signed = useRef(false);
  function reset() {
    const c = canvas.current,
      ctx = c?.getContext('2d');
    if (!ctx || !c) return;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    signed.current = false;
    change('');
  }
  useEffect(reset, []);
  function draw(e: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    const c = e.currentTarget,
      ctx = c.getContext('2d');
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * c.width) / rect.width,
      y = ((e.clientY - rect.top) * c.height) / rect.height;
    if (start) {
      c.setPointerCapture(e.pointerId);
      ctx.beginPath();
      ctx.moveTo(x, y);
    } else if (c.hasPointerCapture(e.pointerId)) {
      ctx.lineTo(x, y);
      ctx.stroke();
      signed.current = true;
    }
  }
  return (
    <details>
      <summary>{t('Signature (optional)')}</summary>
      <p>{t('I acknowledge this handoff and the recorded condition.')}</p>
      <canvas
        aria-label={t('Signature')}
        ref={canvas}
        width="720"
        height="240"
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e, false)}
        onPointerUp={(e) => {
          if (signed.current) change(e.currentTarget.toDataURL('image/jpeg'));
        }}
      />
      <button type="button" onClick={reset}>
        {t('Clear signature')}
      </button>
    </details>
  );
}
