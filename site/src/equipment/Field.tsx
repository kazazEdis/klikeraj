import {useEffect, useRef, useState} from 'react';
import {useLocale} from '../locale';
import {localDay} from '../model';
import {openLoans, type State} from './register';
import {people, savePeople} from './directory';
import {Photo} from './Media';

function tagUrl(tag: string, data?: State) {
  return (
    'https://klikeraj.com/inventory-tracker/#tag=' +
    encodeURIComponent(tag) +
    (data?.rows?.length
      ? '&record=' +
        encodeURIComponent(data.rows.find((v) => v.tag === tag)?.id ?? '')
      : '')
  );
}
export function Labels({data}: {data: State}) {
  const tools = data.tools;
  const {t} = useLocale();
  const [images, set] = useState<string[]>([]);
  const [failed, fail] = useState(false);
  useEffect(() => {
    import('qrcode')
      .then((qr) =>
        Promise.all(
          tools.map((x) => qr.toDataURL(tagUrl(x.tag, data), {width: 320})),
        ),
      )
      .then(set)
      .catch(() => fail(true));
  }, [tools, data]);
  return (
    <>
      <button
        className="primary"
        disabled={!images.length}
        onClick={() => window.print()}
      >
        {t('Print / Save PDF')}
      </button>
      {failed && <p role="alert">{t('Could not generate labels.')}</p>}
      <div className="labels">
        {images.map((src, i) => (
          <div key={i}>
            <img src={src} alt={tools[i].tag} />
            <b>#{tools[i].tag}</b>
            <small>{tools[i].model}</small>
          </div>
        ))}
      </div>
    </>
  );
}

export function Scanner({
  select,
  data,
}: {
  data?: State;
  select: (tag: string) => boolean;
}) {
  const {t} = useLocale();
  const video = useRef<HTMLVideoElement>(null);
  const [message, set] = useState('');
  const target = useRef(select);
  target.current = select;
  useEffect(() => {
    let stopped = false,
      timeout = 0,
      stream: MediaStream | undefined;
    const camera = video.current;
    if (!camera) return;
    const element = camera;
    async function start() {
      const {default: decode} = await import('jsqr');
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: 'environment'}},
      });
      if (stopped) {
        stream.getTracks().forEach((x) => x.stop());
        return;
      }
      element.srcObject = stream;
      await element.play();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      if (!ctx) throw Error();
      function tick() {
        if (stopped || !ctx) return;
        if (element.videoWidth) {
          canvas.width = Math.min(element.videoWidth, 720);
          canvas.height = Math.round(
            (canvas.width * element.videoHeight) / element.videoWidth,
          );
          ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = decode(image.data, image.width, image.height);
          if (code) {
            const tool = decodeTag(code.data, data);
            if (tool && target.current(tool)) return;
            set('Unknown item. Check the register or enter the tag.');
          }
        }
        timeout = window.setTimeout(tick, 230);
      }
      tick();
    }
    start().catch(() => {
      stream?.getTracks().forEach((x) => x.stop());
      if (!stopped) set('Camera unavailable. Enter the tag instead.');
    });
    return () => {
      stopped = true;
      clearTimeout(timeout);
      stream?.getTracks().forEach((x) => x.stop());
      element.srcObject = null;
    };
  }, []);
  return (
    <>
      <video ref={video} muted playsInline />
      <small>{t(message || 'Point your camera at a Klikeraj label.')}</small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!select(String(new FormData(e.currentTarget).get('tag')).trim()))
            set('No matching items.');
        }}
      >
        <label>
          {t('Item tag')}
          <input name="tag" required />
        </label>
        <button>{t('Find item')}</button>
      </form>
    </>
  );
}
export function decodeTag(value: string, data?: State) {
  // Existing construction sites still use labels printed before the URL change.
  const prefix = [tagUrl(''), 'https://klikeraj.com/equipment/#tag='].find(
    (path) => value.startsWith(path),
  );
  if (!prefix) return undefined;
  try {
    const [raw, record] = value.slice(prefix.length).split('&record=');
    const tag = decodeURIComponent(raw);
    if (
      record &&
      data?.rows?.find((v) => v.tag === tag)?.id !== decodeURIComponent(record)
    )
      return undefined;
    return tag;
  } catch {
    return undefined;
  }
}

export function Directory({
  data,
  find,
}: {
  data: State;
  find: (person: string) => void;
}) {
  const {t} = useLocale();
  const [names, set] = useState<string[]>([]);
  const [error, fail] = useState(false);
  useEffect(() => {
    people()
      .then(set)
      .catch(() => fail(true));
  }, []);
  const active = [...openLoans(data).values()];
  async function update(list: string[]) {
    try {
      await savePeople(list);
      set(list);
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <small>{t('Saved on this device')}</small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = String(
            new FormData(e.currentTarget).get('person'),
          ).trim();
          if (name) void update([...new Set([...names, name])]);
          e.currentTarget.reset();
        }}
      >
        <label>
          {t('Person’s name')}
          <input name="person" maxLength={100} required />
        </label>
        <button className="primary">{t('Add person')}</button>
      </form>
      {error && <p role="alert">{t('Storage unavailable')}</p>}
      {[...new Set([...names, ...active.map((l) => l.worker)])]
        .sort()
        .map((n) => (
          <div className="row" key={n}>
            <button onClick={() => find(n)}>
              {n} · {active.filter((l) => l.worker === n).length}
            </button>
            {names.includes(n) && (
              <button onClick={() => update(names.filter((x) => x !== n))}>
                {t('Remove')}
              </button>
            )}
          </div>
        ))}
    </>
  );
}

export function Report({data}: {data: State}) {
  const {t, lang} = useLocale();
  const [day, set] = useState(localDay());
  const dayOf = (time: string) => localDay(Date.parse(time));
  const describe = (tag: string, time: string) => {
    const tool =
      data.rows?.find(
        (x) => x.tag === tag && x.event === 'Issue' && x.from === time,
      ) ?? data.tools.find((x) => x.tag === tag);
    return [tool?.model, tool?.serial, tool?.site].filter(Boolean).join(' · ');
  };
  const entries = data.loans.filter(
    (l) => dayOf(l.out.time) === day || (l.back && dayOf(l.back.time) === day),
  );
  const outstanding = data.loans.filter(
    (l) => dayOf(l.out.time) <= day && (!l.back || dayOf(l.back.time) > day),
  );
  return (
    <>
      <label>
        {t('Shift date')}
        <input
          type="date"
          value={day}
          max={localDay()}
          onChange={(e) => {
            if (e.target.value) set(e.target.value);
          }}
        />
      </label>
      <button className="primary" onClick={() => window.print()}>
        {t('Print / Save PDF')}
      </button>
      <div className="report">
        <h3>
          {t('Shift report')} · {day}
        </h3>
        <b>
          {t('Still out')} · {outstanding.length}
        </b>
        {outstanding.map((l) => (
          <p key={l.tag}>
            #{l.tag} · {describe(l.tag, l.out.time)} · {l.worker} ·{' '}
            {dayOf(l.out.time)}{' '}
            {l.out.expected &&
              ' · ' +
                t(l.out.expected < day ? 'Overdue' : 'Expected return') +
                ' ' +
                l.out.expected}
          </p>
        ))}
        <h3>
          {t('Handoff history')} · {entries.length}
        </h3>
        {entries.map((l, i) => (
          <div key={i} className="loan">
            <b>
              #{l.tag} · {describe(l.tag, l.out.time)} · {l.worker}
            </b>
            {[l.out, l.back].map(
              (c, j) =>
                c &&
                dayOf(c.time) === day && (
                  <div key={j}>
                    <p>
                      {t(j ? 'Returned' : 'Issued')} ·{' '}
                      {new Date(c.time).toLocaleTimeString(lang)} ·{' '}
                      {t(c.condition)} · {c.note}{' '}
                      {c.actor && ' · ' + t('Recorded by') + ' ' + c.actor}
                    </p>
                    {c.signature && (
                      <Photo id={c.signature} label={t('Signature')} />
                    )}
                  </div>
                ),
            )}
          </div>
        ))}
      </div>
    </>
  );
}
