import {templates, type Template} from './workflow';
import Custom from './Custom';
import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {
  addLedger,
  listLedgers,
  restoreLedger,
  currencies,
  type Ledger,
} from './ledger';
import {unpack} from './backup';
import {
  inventories,
  inventoryId,
  newInventory,
  switchInventory,
} from '../equipment/inventories';
import Loans from './Loans';
import './loans.css';

export default function Ledgers() {
  const {t, lang, navigate} = useLocale();
  const [ledgers, set] = useState<Ledger[]>([]);
  const [active, open] = useState<Ledger>();
  const [type, choose] = useState('Custom');
  const [creating, create] = useState(false);
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  const [invalid, reject] = useState(false);
  const tracker = (lang === 'hr' ? '/hr/' : '/') + 'ledgers/?type=inventory';
  const items = [{id: '', name: t('Main inventory')}, ...inventories()];
  useEffect(() => {
    listLedgers()
      .then(set)
      .catch(() => fail(true));
  }, []);
  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    wait(true);
    reject(false);
    fail(false);
    try {
      const ledger = await restoreLedger(
        unpack(await file.text()),
        items.map((x) => x.name),
      );
      set(await listLedgers());
      open(ledger);
    } catch {
      reject(true);
    } finally {
      input.value = '';
      wait(false);
    }
  }
  if (active?.custom)
    return <Custom key={active.id} ledger={active} back={() => open(undefined)} />;
  if (active)
    return (
      <Loans key={active.id} ledger={active} back={() => open(undefined)} />
    );
  return (
    <div className="loans">
      <div className="row">
        <h1>{t('Ledgers')}</h1>
        <button
          className="primary"
          onClick={() => {
            create(!creating);
            fail(false);
          }}
        >
          {t(creating ? 'Cancel' : 'New ledger')}
        </button>
      </div>
      <p>{t('Choose a ledger or create one with your own fields.')}</p>
      {creating && (
        <form
          className="ledger-create"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const name = String(form.get('name')).trim();
            wait(true);
            fail(false);
            try {
              if (
                [...items, ...ledgers].some(
                  (x) => x.name.toLowerCase() === name.toLowerCase(),
                )
              )
                throw Error();
              if (type === 'Inventory tracker') {
                newInventory(name, tracker);
                return;
              }
              const ledger = await addLedger(
                name,
                type === 'Currency' ? String(form.get('currency')) : '',
                type in templates,
                type in templates ? (type as Template) : undefined,
              );
              set(await listLedgers());
              open(ledger);
              create(false);
            } catch {
              fail(true);
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            {t('Ledger name')}
            <input
              name="name"
              required
              maxLength={70}
              placeholder={t('Example: Friends')}
            />
          </label>
          <label>
            {t('Ledger type')}
            <select value={type} onChange={(e) => choose(e.target.value)}>
              <optgroup label={t('Editable workflows')}>
                {Object.keys(templates).map((x) => (
                  <option key={x} value={x}>
                    {t(x)}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('Google Sheets and signed records')}>
                {['Inventory tracker', 'Currency', 'Other loans'].map((x) => (
                  <option key={x} value={x}>
                    {t(x)}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {type === 'Currency' && (
            <label>
              {t('Currency')}
              <select name="currency">
                {currencies.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          )}
          {type in templates && (
            <b>{templates[type as Template].map((x) => t(x)).join(' → ')}</b>
          )}
          <small>
            {t(
              type in templates
                ? 'Define your own fields or start from an example. Saved in this browser only.'
                : type === 'Inventory tracker'
                  ? 'Track tagged items, photos and returns. Switching inventories ends your Google session.'
                  : 'Request and confirm with a friend using signed files. Each person keeps a local copy.',
            )}
          </small>
          <button className="primary" disabled={busy}>
            {t('Create ledger')}
          </button>
        </form>
      )}
      {failed && (
        <p role="alert">
          {t('Choose a unique name and allow browser storage.')}
        </p>
      )}
      <div className="ledger-list">
        {items.map((x) => (
          <button
            key={x.id}
            onClick={() => {
              try {
                if (x.id === inventoryId) navigate(tracker);
                else switchInventory(x.id, tracker);
              } catch {
                fail(true);
              }
            }}
          >
            <b>{x.name}</b>
            <small>{t('Inventory tracker')} →</small>
          </button>
        ))}
        {ledgers.map((x) => (
          <button key={x.id} onClick={() => open(x)}>
            <b>{x.name}</b>
            <small>
              {x.custom
                ? t(x.template ?? 'Custom')
                : x.currency || t('Other loans')}{' '}
              →
            </small>
          </button>
        ))}
      </div>
      <label className="field-box">
        {t('Restore a ledger backup')}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => void restore(e.currentTarget)}
        />
        <small>
          {t('Adds a separate ledger. Existing ledgers stay unchanged.')}
        </small>
      </label>
      {invalid && (
        <p role="alert">
          {t(
            'Could not restore. Choose a full ledger backup and check browser storage. Inventory and counter backups open from their own screens.',
          )}
        </p>
      )}
      <small>
        {t(
          'Received a loan file? Open or create a ledger of the same type and currency, then choose Open record.',
        )}
      </small>
    </div>
  );
}
