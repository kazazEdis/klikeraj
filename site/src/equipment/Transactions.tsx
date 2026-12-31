import {ModelReview, useModelOptions} from './ModelReview';
import {reviewModels} from './models';
import {draftItems} from './ItemList';
import {AssetFields, assetValues} from './AssetFields';
import {Photo, Signature, TeamMode} from './Media';
import {people} from './directory';
import {useContext, useEffect, useMemo, useState} from 'react';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {identity} from './google';
import {localDay, uid} from '../model';
import {
  reasons,
  conditions,
  handoff,
  openLoans,
  type Condition,
  type Tool,
  type Inspection,
  type State,
} from './register';
import {compress, type Photos} from './storage';

export interface Actions {
  data: State;
  commit: (next: State, photos?: Photos) => Promise<void>;
  // `texts` explains errors that mean something else than usual here.
  run: (
    action: () => Promise<void>,
    failure?: string,
    texts?: Record<string, string>,
  ) => void;
}
export function ToolForm({tool, data, commit, run}: Actions & {tool?: Tool}) {
  const {t} = useLocale();
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [serial, serialChange] = useState(tool?.serial ?? '');
  const duplicate = data.tools.find(
    (x) =>
      x !== tool &&
      serial.trim() &&
      x.serial.toUpperCase() === serial.trim().toUpperCase(),
  );
  const [model, setModel] = useState(tool?.model ?? '');
  const {id, options} = useModelOptions(data.tools);
  const review = useMemo(
    () => reviewModels(data.tools, [{model}]),
    [data.tools, model],
  );
  const out = tool && openLoans(data).has(tool.tag);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const text = (key: string) => String(form.get(key) ?? '').trim();
        const asset = assetValues(text, data.tools, review.names[0], tool);
        if (
          (asset.reserved || asset.start || asset.end) &&
          (!asset.reserved ||
            !asset.start ||
            !asset.end ||
            asset.start > asset.end)
        ) {
          setError('Enter a borrower and a valid reservation period.');
          return;
        }
        if (asset.minimum && !asset.quantity) {
          setError('Enter the quantity on hand.');
          return;
        }
        const next = {
          category: text('category') || undefined,
          asset,
          cover: photo ? uid() : tool?.cover,
          tag: tool?.tag ?? text('tag'),
          model: tool && model === tool.model ? model : review.names[0],
          serial: text('serial'),
          hold: form.has('hold') || !!text('reason'),
          reason:
            reasons.find((x) => x === text('reason')) ??
            (form.has('hold') ? ('Under repair' as const) : undefined),
          site: text('site'),
          serviced: text('serviced'),
          due: text('due'),
          cost: text('cost'),
        };
        if (
          !next.tag ||
          !next.model ||
          data.tools.some(
            (x) => x !== tool && x.tag.toUpperCase() === next.tag.toUpperCase(),
          )
        ) {
          setError('Use a unique tag and enter a name or model.');
          return;
        }
        const tools = tool
          ? data.tools.map((x) => (x === tool ? next : x))
          : [...data.tools, next];
        run(
          async () => {
            const photos = new Map<string, string>();
            if (photo && next.cover)
              photos.set(next.cover, await compress(photo));
            await commit({...data, tools, dirty: true}, photos);
          },
          photo ? 'Cannot read this photo. Try a JPEG or PNG.' : undefined,
        );
      }}
    >
      <label>
        {t('Item tag')}
        <input
          name="tag"
          placeholder="01"
          required
          maxLength={40}
          readOnly={!!tool}
          defaultValue={tool?.tag ?? draftItems(data.tools, [''])[0].tag}
        />
      </label>
      <label>
        {t('Name or model')}
        <input
          autoFocus={!tool}
          name="model"
          placeholder={t('Travel tripod')}
          required
          maxLength={100}
          list={id}
          autoComplete="off"
          value={model}
          onChange={(event) => setModel(event.target.value)}
        />
      </label>
      {options}
      <ModelReview added={review.added} replace={(_, name) => setModel(name)} />
      {review.names[0] !== model &&
        model !== tool?.model &&
        review.names[0] && (
          <small>
            {t('Saved spelling')} · {review.names[0]}
          </small>
        )}
      <label>
        {t('Serial number')}
        <input
          name="serial"
          placeholder={t('Optional')}
          maxLength={100}
          value={serial}
          onChange={(e) => serialChange(e.target.value)}
        />
      </label>
      {duplicate && (
        <label key={serial}>
          <input type="checkbox" required />
          {t('Serial already used. Keep both?')} #{duplicate.tag}
        </label>
      )}
      <AssetFields
        tools={data.tools}
        tool={tool}
        photo={photo}
        setPhoto={setPhoto}
        out={!!out}
      />
      <label>
        {t('Location')}
        <input
          name="site"
          maxLength={100}
          list="sites"
          defaultValue={tool?.site}
        />
        <datalist id="sites">
          {[...new Set(data.tools.map((x) => x.site).filter(Boolean))].map(
            (x) => (
              <option key={x}>{x}</option>
            ),
          )}
        </datalist>
      </label>
      <details open={tool?.hold}>
        <summary>{t('Maintenance')}</summary>
        <label>
          {t('Service notes')}
          <input
            name="serviceNote"
            maxLength={500}
            defaultValue={tool?.asset?.serviceNote}
          />
        </label>
        <label>
          {t('Last service')}
          <input name="serviced" type="date" defaultValue={tool?.serviced} />
        </label>
        <label>
          {t('Repair cost (€)')}
          <input
            name="cost"
            type="number"
            step="0.01"
            min="0"
            max="999999999"
            defaultValue={tool?.cost}
          />
        </label>
        <label>
          {t('Next inspection')}
          <input name="due" type="date" defaultValue={tool?.due} />
        </label>
      </details>
      <label>
        {t('Hold reason')}
        <select
          name="reason"
          defaultValue={
            tool?.reason === 'Under repair' ? '' : (tool?.reason ?? '')
          }
        >
          <option value="">{t('None')}</option>
          {reasons
            .filter(
              (r) =>
                r !== 'Under repair' &&
                (!out || r !== 'Retired') &&
                (r !== 'Damaged' || tool?.reason === 'Damaged'),
            )
            .map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
        </select>
      </label>
      {!out && (
        <label>
          <input
            type="checkbox"
            name="hold"
            defaultChecked={
              tool?.hold && (!tool.reason || tool.reason === 'Under repair')
            }
          />
          {t('On hold for repair')}
        </label>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <button className="primary">
        {t(tool ? 'Save changes' : 'Add item')}
      </button>
    </form>
  );
}

function Evidence({check, label}: {check: Inspection; label: string}) {
  const {lang, t} = useLocale();
  return (
    <div className="evidence">
      <strong>{t(label)}</strong>
      <small>
        {new Date(check.time).toLocaleString(lang, {
          dateStyle: 'short',
          timeStyle: 'short',
        })}
      </small>
      {check.photo ? (
        [check.photo, ...(check.extra ?? [])].map((id, i) => (
          <Photo key={i} id={id} label={t(label)} />
        ))
      ) : (
        <small>{t('No photo')}</small>
      )}
      {check.signature && (
        <>
          <small>{t('Signature')}</small>
          <Photo id={check.signature} label={t('Signature')} />
        </>
      )}
      <b>{t(check.condition)}</b>
      {check.actor && (
        <small>
          {t('Recorded by')} · {check.actor}
        </small>
      )}
      {check.expected && (
        <small>
          {t('Expected return')} · {check.expected}
        </small>
      )}
      {check.note && <p>{check.note}</p>}
    </div>
  );
}
export function Inspect({
  tool,
  data,
  commit,
  run,
  token,
}: Actions & {tool: Tool; token?: string}) {
  const {t} = useLocale();
  const loans = openLoans(data);
  const loan = loans.get(tool.tag);
  const [more, setMore] = useState<string[]>([]);
  const eligible = data.tools.filter(
    (x) =>
      x.tag !== tool.tag &&
      (loan
        ? loans.get(x.tag)?.worker === loan.worker
        : x.asset?.quantity === undefined && !x.hold && !loans.has(x.tag)),
  );
  const [condition, choose] = useState<Condition>('Good');
  const [images, setImages] = useState<string[]>([]);
  const [signature, sign] = useState('');
  const shared = useContext(TeamMode);
  const [directory, setDirectory] = useState<string[]>([]);
  useEffect(() => {
    if (shared) return;
    people()
      .then(setDirectory)
      .catch(() => {});
  }, [shared]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [worker, setWorker] = useState(loan?.worker ?? '');
  async function select(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    if (files.length + images.length > 6) {
      fail('Up to six photos per inspection.');
      return;
    }
    wait(true);
    fail('');
    try {
      const added = [];
      for (const file of files) added.push(await compress(file));
      setImages([...images, ...added]);
    } catch {
      fail('Cannot read this photo. Try a JPEG or PNG.');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {tool.cover && <Photo id={tool.cover} label={t('Registration photo')} />}
      {tool.asset?.accessories && (
        <p>
          {t('Included accessories')} · {tool.asset.accessories}
        </p>
      )}
      {tool.asset?.reserved && (
        <p>
          {t('Reserved for')} · {tool.asset.reserved} · {tool.asset.start} –{' '}
          {tool.asset.end}
        </p>
      )}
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
          const media = new Map<string, string>();
          function attach(image: string) {
            const key = uid();
            media.set(key, image);
            return key;
          }
          const [photo = '', ...extra] = images.map(attach);
          const expected =
            String(new FormData(e.currentTarget).get('expected') ?? '') ||
            undefined;
          if (
            !loan &&
            [tool, ...eligible.filter((x) => more.includes(x.tag))].some(
              (x) =>
                x.asset?.reserved &&
                x.asset.reserved.toLowerCase() !==
                  worker.trim().toLowerCase() &&
                x.asset.end! >= localDay() &&
                (!expected || expected >= x.asset.start!),
            ) &&
            !confirm(t('Reservation overlaps this loan. Continue anyway?'))
          )
            return;
          if (condition === 'Damaged' && !images.length) return;
          const check = {
            expected,
            time: new Date().toISOString(),
            condition,
            note,
            photo,
            extra: extra.length ? extra : undefined,
            signature: signature ? attach(signature) : undefined,
          };
          run(async () => {
            const actor =
              // Only a shared sheet records who made the handoff.
              token && (shared || (data.link && navigator.onLine))
                ? await identity(token)
                : undefined;
            const next = [
              tool,
              ...eligible.filter((x) => more.includes(x.tag)),
            ].reduce<import('./register').Register>(
              (prev, x) => handoff(prev, x, worker, {...check, actor}, !!loan),
              data,
            );
            await commit({...data, ...next, dirty: true}, media);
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
              {[
                ...new Set([...directory, ...data.loans.map((l) => l.worker)]),
              ].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </datalist>
          </label>
        )}
        {!loan && (
          <label>
            {t('Expected return')}
            <input type="date" name="expected" min={localDay()} />
          </label>
        )}
        {!!eligible.length && (
          <details>
            <summary>
              {t('Include more items')} · {more.length}
            </summary>
            <small>
              {t(
                'The same condition, photos and signature apply to all selected items. Record exceptions separately.',
              )}
            </small>
            {tool.asset?.kit && (
              <button
                type="button"
                onClick={() =>
                  setMore(
                    eligible
                      .filter((x) => x.asset?.kit === tool.asset?.kit)
                      .map((x) => x.tag),
                  )
                }
              >
                {t('Select kit')} · {tool.asset.kit}
              </button>
            )}
            <div className="bulk-list">
              {eligible.map((x) => (
                <label key={x.tag}>
                  <input
                    type="checkbox"
                    checked={more.includes(x.tag)}
                    onChange={(e) =>
                      setMore(
                        e.target.checked
                          ? [...more, x.tag]
                          : more.filter((y) => y !== x.tag),
                      )
                    }
                  />
                  #{x.tag} · {x.model} {x.site}
                </label>
              ))}
            </div>
          </details>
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
          <small className="danger">
            {t(
              'Damage requires a photo. Selected items will be placed on hold.',
            )}
          </small>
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
              multiple
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={select}
            />
          </label>
        </div>
        {busy && <small>{t('Loading…')}</small>}
        {error && <p role="alert">{t(error)}</p>}
        {images.map((image, i) => (
          <div key={i}>
            <img className="preview" alt={t('Condition photo')} src={image} />
            <button
              type="button"
              onClick={() =>
                setImages(images.filter((_, index) => index !== i))
              }
            >
              {t('Remove photo')}
            </button>
          </div>
        ))}
        <Signature change={sign} />
        <button
          disabled={
            busy ||
            !worker.trim() ||
            (condition === 'Damaged' && !images.length)
          }
          className="primary"
        >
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
  prepare,
}: {
  tool: Tool;
  data: State;
  prepare: React.PointerEventHandler<HTMLButtonElement>;
  edit: (button: EventTarget) => void;
}) {
  const {t} = useLocale();
  const loans = data.loans.filter((x) => x.tag === tool.tag).reverse();
  return (
    <>
      <div className="row">
        <small>{tool.serial || t('No serial number')}</small>
        <button onPointerDown={prepare} onClick={(e) => edit(e.currentTarget)}>
          <Icon name="edit" />
          {t('Edit item')}
        </button>
      </div>
      <p>
        {t('Times issued')} · {loans.length}
      </p>
      {tool.cover && <Photo id={tool.cover} label={t('Registration photo')} />}
      <small>
        {[
          tool.asset?.manufacturer,
          tool.category,
          tool.asset?.subcategory,
          tool.asset?.kit,
          tool.asset?.accessories,
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {data.rows
        ?.filter(
          (v) =>
            v.tag === tool.tag &&
            (v.event === 'Edit' || v.event === 'Register'),
        )
        .reverse()
        .map((v) => (
          <small key={v.id}>
            {v.reason && t(v.reason)} {v.from.slice(0, 10)} · {v.site}{' '}
            {v.serviced && ' · ' + t('Last service') + ' ' + v.serviced}{' '}
            {v.cost && ' · €' + v.cost} {v.asset?.serviceNote}{' '}
            {v.asset?.quantity &&
              ' · ' + t('Quantity on hand') + ' ' + v.asset.quantity}{' '}
            {v.due && ' · ' + t('Next inspection') + ' ' + v.due}
          </small>
        ))}
      {!loans.length && <p>{t('No handoffs yet.')}</p>}
      {loans.map((l, i) => (
        <div className="loan" key={i}>
          <h3>{l.worker}</h3>
          <button
            onClick={(e) => {
              const el = e.currentTarget.parentElement!;
              el.classList.add('receipt');
              try {
                window.print();
              } finally {
                el.classList.remove('receipt');
              }
            }}
          >
            {t('Print receipt')}
          </button>
          <b>
            #{tool.tag} · {tool.model} · {tool.serial}
          </b>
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
