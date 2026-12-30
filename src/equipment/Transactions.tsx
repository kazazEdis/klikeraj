import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {uid} from '../model';
import {
  conditions,
  handoff,
  openLoans,
  type Condition,
  type Tool,
  type Inspection,
  type State,
} from './register';
import {compress, readPhoto, type Photos} from './storage';

export interface Actions {
  data: State;
  commit: (next: State, photos?: Photos) => Promise<void>;
  run: (action: () => Promise<void>, failure?: string) => void;
}
export function ToolForm({tool, data, commit, run}: Actions & {tool?: Tool}) {
  const {t} = useLocale();
  const [error, setError] = useState('');
  const out = tool && openLoans(data).has(tool.tag);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const text = (key: string) => String(form.get(key) ?? '').trim();
        const next = {
          tag: tool?.tag ?? text('tag'),
          model: text('model'),
          serial: text('serial'),
          hold: form.has('hold'),
        };
        if (
          !next.tag ||
          !next.model ||
          data.tools.some(
            (x) => x !== tool && x.tag.toUpperCase() === next.tag.toUpperCase(),
          )
        ) {
          setError('Use a unique tag and enter the model.');
          return;
        }
        const tools = tool
          ? data.tools.map((x) => (x === tool ? next : x))
          : [...data.tools, next];
        run(() => commit({...data, tools, dirty: true}));
      }}
    >
      <label>
        {t('Tool tag')}
        <input
          name="tag"
          placeholder="01"
          required
          maxLength={40}
          readOnly={!!tool}
          defaultValue={tool?.tag}
        />
      </label>
      <label>
        {t('Model')}
        <input
          name="model"
          placeholder="Bosch GBH 240"
          required
          maxLength={100}
          defaultValue={tool?.model}
        />
      </label>
      <label>
        {t('Serial number')}
        <input
          name="serial"
          placeholder={t('Optional')}
          maxLength={100}
          defaultValue={tool?.serial}
        />
      </label>
      {!out && (
        <label>
          <input type="checkbox" name="hold" defaultChecked={tool?.hold} />
          {t('On hold for repair')}
        </label>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <button className="primary">
        {t(tool ? 'Save changes' : 'Add tool')}
      </button>
    </form>
  );
}

function Evidence({check, label}: {check: Inspection; label: string}) {
  const {lang, t} = useLocale();
  const [src, set] = useState<string>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!check.photo) return;
    let active = true;
    readPhoto(check.photo)
      .then((url) => {
        if (active) {
          set(url);
          fail(!url);
        }
      })
      .catch(() => fail(true));
    return () => {
      active = false;
    };
  }, [check.photo]);
  return (
    <div className="evidence">
      <strong>{t(label)}</strong>
      <small>
        {new Date(check.time).toLocaleString(lang, {
          dateStyle: 'short',
          timeStyle: 'short',
        })}
      </small>
      {src ? (
        <a href={src} download={label + '-' + check.time.slice(0, 10) + '.jpg'}>
          <img alt={t(label)} src={src} />
          {t('Download photo')}
        </a>
      ) : (
        <small>
          {t(
            failed
              ? 'Photo unavailable'
              : check.photo
                ? 'Loading…'
                : 'No photo',
          )}
        </small>
      )}
      <b>{t(check.condition)}</b>
      {check.note && <p>{check.note}</p>}
    </div>
  );
}
export function Inspect({tool, data, commit, run}: Actions & {tool: Tool}) {
  const {t} = useLocale();
  const loan = openLoans(data).get(tool.tag);
  const [condition, choose] = useState<Condition>('Good');
  const [image, setImage] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [worker, setWorker] = useState(loan?.worker ?? '');
  async function select(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    wait(true);
    fail('');
    try {
      setImage(await compress(file));
    } catch {
      fail('Cannot read this photo. Try a JPEG or PNG.');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {loan && (
        <>
          <b>{loan.worker}</b>
          <Evidence label="Issued" check={loan.out} />
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const note = String(
            new FormData(e.currentTarget).get('note') ?? '',
          ).trim();
          const photo = image ? uid() : '';
          const check = {
            time: new Date().toISOString(),
            condition,
            note,
            photo,
          };
          run(async () => {
            const next = handoff(data, tool, worker, check, !!loan);
            await commit(
              {...data, ...next, dirty: true},
              image ? new Map([[photo, image]]) : undefined,
            );
          });
        }}
      >
        {!loan && (
          <label>
            {t('Issued to')}
            <input
              required
              maxLength={100}
              value={worker}
              list="workers"
              aria-label={t('Issued to')}
              onChange={(e) => setWorker(e.target.value)}
              placeholder={t('Person’s name')}
            />
            <datalist id="workers">
              {[...new Set(data.loans.map((l) => l.worker))].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </datalist>
          </label>
        )}
        <strong>{t(loan ? 'Return condition' : 'Condition at issue')}</strong>
        <div className="seg">
          {conditions
            .filter((c) => loan || c !== 'Damaged')
            .map((c) => (
              <button
                type="button"
                aria-pressed={condition === c}
                key={c}
                onClick={() => choose(c)}
              >
                {t(c)}
              </button>
            ))}
        </div>
        {condition === 'Damaged' && (
          <small>{t('This tool will be held for repair.')}</small>
        )}
        <label>
          {t('Condition notes')}
          <input
            name="note"
            maxLength={500}
            placeholder={t('Scratches, missing parts…')}
          />
        </label>
        <div className="photo-actions">
          <label>
            <Icon name="camera" />
            {t('Take photo')}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              onChange={select}
            />
          </label>
          <label>
            {t('Upload photo')}
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={select}
            />
          </label>
        </div>
        {busy && <small>{t('Loading…')}</small>}
        {error && <p role="alert">{t(error)}</p>}
        {image && (
          <>
            <img className="preview" alt={t('Condition photo')} src={image} />
            <button type="button" onClick={() => setImage('')}>
              {t('Remove photo')}
            </button>
          </>
        )}
        <button disabled={busy || !worker.trim()} className="primary">
          {t(loan ? 'Confirm return' : 'Confirm checkout')}
        </button>
      </form>
    </>
  );
}
export function Log({
  tool,
  data,
  edit,
}: {
  tool: Tool;
  data: State;
  edit: () => void;
}) {
  const {t} = useLocale();
  const loans = data.loans.filter((x) => x.tag === tool.tag).reverse();
  return (
    <>
      <div className="row">
        <small>{tool.serial || t('No serial number')}</small>
        <button onClick={edit}>
          <Icon name="edit" />
          {t('Edit tool')}
        </button>
      </div>
      {!loans.length && <p>{t('No handoffs yet.')}</p>}
      {loans.map((l, i) => (
        <div className="loan" key={i}>
          <h3>{l.worker}</h3>
          <div className="comparison">
            <Evidence check={l.out} label="Issued" />
            {l.back ? (
              <Evidence check={l.back} label="Returned" />
            ) : (
              <b>{t('Still out')}</b>
            )}
          </div>
        </div>
      ))}
    </>
  );
}
