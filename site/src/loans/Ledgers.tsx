import {layouts, preset, templates, type Template} from './workflow';
import Custom from './Custom';
import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {
  addLedger,
  listLedgers,
  createLedger,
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

type Kind = Template | 'Inventory tracker' | 'Currency' | 'Other loans';
const isTemplate = (kind: Kind): kind is Template => kind in templates;
const proposed: [title: string, kinds: [Kind, string][]][] = [
  [
    'Proposed templates',
    [
      ['Lending & borrowing', 'Who borrowed what, and whether it came back.'],
      ['Money', 'Who owes whom, from request to repayment.'],
      ['Shared expenses', 'Household or trip costs with receipts.'],
      ['Carpool', 'Drivers, routes, passengers and costs.'],
      ['Work hours', 'Hours by person, from logged to paid.'],
      ['Maintenance', 'Faults and repairs with photos and costs.'],
      ['Vehicle log', 'Mileage, fuel and costs.'],
      ['Shared resources', 'Reservations for rooms, vehicles or equipment.'],
      ['Inventory & logistics', 'Goods received, stored, issued and returned.'],
    ],
  ],
  [
    'Google Sheets and signed records',
    [
      ['Inventory tracker', 'Tagged items with QR labels, photos and team access.'],
      ['Currency', 'Loans both people confirm with signed files.'],
      ['Other loans', 'Lent items both people confirm with signed files.'],
    ],
  ],
];
export default function Ledgers() {
  const {t, lang, navigate} = useLocale();
  const [ledgers, set] = useState<Ledger[]>([]);
  const [active, open] = useState<Ledger>();
  const [type, choose] = useState<Kind>();
  // Undefined until the list loads. New visitors see the templates at once.
  const [creating, create] = useState<boolean>();
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  const [invalid, reject] = useState(false);
  const tracker = (lang === 'hr' ? '/hr/' : '/') + 'ledgers/?type=inventory';
  const items = [{id: '', name: t('Main inventory')}, ...inventories()];
  useEffect(() => {
    listLedgers()
      .then((list) => {
        set(list);
        create((old) => old ?? !list.length);
      })
      .catch(() => fail(true));
  }, []);
  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    wait(true);
    reject(false);
    fail(false);
    try {
      const ledger = await createLedger(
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
  // Reload the list, because the open ledger may be renamed or deleted.
  function leave() {
    open(undefined);
    listLedgers()
      .then(set)
      .catch(() => fail(true));
  }
  function freeName(kind: Kind) {
    const taken = [...items, ...ledgers].map((x) => x.name.toLowerCase());
    const name = t(kind);
    let result = name;
    for (let i = 2; taken.includes(result.toLowerCase()); i++)
      result = name + ' (' + i + ')';
    return result;
  }
  if (active?.custom)
    return (
      <Custom
        key={active.id}
        ledger={active}
        back={leave}
        reserved={items.map((x) => x.name)}
        renamed={(name) => open({...active, name})}
      />
    );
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
            choose(undefined);
            fail(false);
          }}
        >
          {t(creating ? 'Cancel' : 'New ledger')}
        </button>
      </div>
      <p>{t('Open a ledger or start a new one from a template.')}</p>
      {creating && !type && (
        <div>
          {proposed.map(([title, kinds]) => (
            <div key={title}>
              <h2>{t(title)}</h2>
              <div className="ledger-list">
                {kinds.map(([kind, summary]) => (
                  <button key={kind} onClick={() => choose(kind)}>
                    <b>{t(kind)}</b>
                    <small>{t(summary)}</small>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button onClick={() => choose('Custom')}>
            {t('Start with a blank ledger')}
          </button>
        </div>
      )}
      {creating && type && (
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
              const ledger =
                isTemplate(type) && type !== 'Custom'
                  ? await createLedger({
                      name,
                      template: type,
                      book: {revision: 1, entries: [], ...preset(type, t)},
                    })
                  : await addLedger(
                      name,
                      type === 'Currency' ? String(form.get('currency')) : '',
                      type === 'Custom',
                      type === 'Custom' ? type : undefined,
                    );
              set(await listLedgers());
              open(ledger);
              create(false);
              choose(undefined);
            } catch {
              fail(true);
            } finally {
              wait(false);
            }
          }}
        >
          <button
            type="button"
            onClick={() => {
              choose(undefined);
              fail(false);
            }}
          >
            ← {t('Proposed templates')}
          </button>
          <h2>{t(type === 'Custom' ? 'Blank ledger' : type)}</h2>
          {isTemplate(type) && type !== 'Custom' && (
            <>
              <div>
                <small>{t('Ledger fields')}</small>
                <div>{layouts[type].map(([x]) => t(x)).join(' · ')}</div>
              </div>
              {!!templates[type].length && (
                <div>
                  <small>{t('Workflow')}</small>
                  <div>{templates[type].map((x) => t(x)).join(' → ')}</div>
                </div>
              )}
            </>
          )}
          <label>
            {t('Ledger name')}
            <input
              name="name"
              required
              maxLength={70}
              defaultValue={type === 'Custom' ? '' : freeName(type)}
              placeholder={t('Example: Friends')}
            />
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
          <small>
            {t(
              type === 'Custom'
                ? 'Define your own fields and steps. Saved in this browser only.'
                : isTemplate(type)
                  ? 'Ready to use. You can change fields and steps later. Saved in this browser only.'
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
      {creating && <h2>{t('My ledgers')}</h2>}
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
