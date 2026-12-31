import {preset, templates, type Template} from './workflow';
import Custom from './Custom';
import {onSave} from '../records';
import {DriveStatus} from '../sync/DriveStatus';
import {useDrive} from '../sync/session';
import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {Handle, reorder} from '../Sortable';
import {remember, sorted} from './order';
import {
  addLedger,
  catalogKey,
  createLedger,
  listLedgers,
  currencies,
  type Ledger,
} from './ledger';
import {unpack} from './backup';
import {isLoanBackup} from './recovery';
import {UnlockLoans} from './LoanBackup';
import {
  inventories,
  inventoryId,
  newInventory,
  switchInventory,
} from '../equipment/inventories';
import Loans from './Loans';
import './loans.css';

const summaries: Partial<Record<string, string>> = {
  'Lending & borrowing': 'Who borrowed what, and whether it came back.',
  Money: 'Who owes whom, from request to repayment.',
  'Shared expenses': 'Household or trip costs with receipts.',
  Carpool: 'Drivers, routes, passengers and costs.',
  'Work hours': 'Hours by person, from logged to paid.',
  Maintenance: 'Faults and repairs with photos and costs.',
  'Vehicle log': 'Mileage, fuel and costs.',
  'Shared resources': 'Reservations for rooms, vehicles or equipment.',
  'Inventory & logistics': 'Goods received, stored, issued and returned.',
};
export default function Ledgers() {
  const {t, lang, navigate, ledger: id, openLedger} = useLocale();
  const [ledgers, set] = useState<Ledger[]>();
  const {account} = useDrive();
  const active = ledgers?.find((x) => x.id === id);
  const [type, choose] = useState('Lending & borrowing');
  const [creating, create] = useState(false);
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  const [invalid, reject] = useState(false);
  const [locked, unlock] = useState('');
  const tracker = (lang === 'hr' ? '/hr/' : '/') + 'ledgers/?type=inventory';
  const items = [{id: '', name: t('Main inventory')}, ...inventories()];
  useEffect(() => {
    listLedgers()
      .then(set)
      .catch(() => {
        set([]);
        fail(true);
      });
    // Read again on return, because the open ledger may be renamed or deleted.
  }, [id]);
  // Sync can add, rename or delete ledgers while the list is open.
  useEffect(
    () =>
      onSave((key) => {
        if (key === catalogKey) void listLedgers().then(set, () => {});
      }),
    [],
  );
  async function show(ledger: Ledger) {
    set(await listLedgers());
    openLedger(ledger.id);
  }
  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    wait(true);
    reject(false);
    fail(false);
    unlock('');
    try {
      const raw = await file.text();
      if (isLoanBackup(raw)) {
        unlock(raw);
        return;
      }
      await show(
        await createLedger(
          unpack(raw),
          items.map((x) => x.name),
        ),
      );
    } catch {
      reject(true);
    } finally {
      input.value = '';
      wait(false);
    }
  }
  // Same as the browser's Back button, which also checks for unsaved typing.
  const leave = () => history.back();
  if (!ledgers) return <p role="status">{t('Loading…')}</p>;
  if (active?.custom)
    return (
      <Custom
        key={active.id}
        ledger={active}
        back={leave}
        reserved={items.map((x) => x.name)}
        renamed={(name) =>
          set(ledgers.map((x) => (x === active ? {...x, name} : x)))
        }
      />
    );
  if (active) return <Loans key={active.id} ledger={active} back={leave} />;
  const rows = sorted([
    ...items.map((x) => ({
      key: 'inventory:' + x.id,
      name: x.name,
      type: t('Inventory tracker'),
      open() {
        if (x.id === inventoryId) navigate(tracker);
        else switchInventory(x.id, tracker);
      },
    })),
    ...ledgers.map((x) => ({
      key: x.id,
      name: x.name,
      type: x.custom
        ? t(x.template ?? 'Custom')
        : x.currency || t('Other loans'),
      open: () => openLedger(x.id),
    })),
  ]);
  function move(from: string, to: string) {
    const keys = rows.map((x) => x.key);
    try {
      remember(reorder(keys, keys.indexOf(from), keys.indexOf(to)));
      set([...(ledgers ?? [])]);
    } catch {
      fail(true);
    }
  }
  return (
    <div className="loans">
      <div className="row">
        <h1>{t('Ledgers')}</h1>
        <button
          className="primary"
          onClick={() => {
            create(!creating);
            reject(false);
            fail(false);
            unlock('');
          }}
        >
          {t(creating ? 'Cancel' : 'New ledger')}
        </button>
      </div>
      <p>{t('Choose a ledger or create one with your own fields.')}</p>
      <DriveStatus />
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
              const ledger =
                type in summaries
                  ? await createLedger({
                      name,
                      template: type as Template,
                      book: {
                        revision: 1,
                        entries: [],
                        ...preset(type as Template, t),
                      },
                    })
                  : await addLedger(
                      name,
                      type === 'Currency' ? String(form.get('currency')) : '',
                      type === 'Custom',
                      type === 'Custom' ? type : undefined,
                    );
              set(await listLedgers());
              openLedger(ledger.id);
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
              <optgroup label={t('Proposed templates')}>
                {Object.keys(summaries).map((x) => (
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
              <option value="Custom">{t('Blank ledger')}</option>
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
          {!!templates[type as Template]?.length && (
            <b>{templates[type as Template].map((x) => t(x)).join(' → ')}</b>
          )}
          <small>
            {summaries[type] && t(summaries[type]) + ' '}
            {t(
              type === 'Custom'
                ? 'Define your own fields and steps.'
                : type in summaries
                  ? 'Ready to use. You can change fields and steps later.'
                  : type === 'Inventory tracker'
                    ? 'Track tagged items, photos and returns. Switching inventories ends your Google session.'
                    : 'Request and confirm with a friend using signed files. Each person keeps a local copy.',
            )}
            {(type === 'Custom' || type in summaries) &&
              !account &&
              ' ' + t('Saved in this browser only.')}
          </small>
          <button className="primary" disabled={busy}>
            {t('Create ledger')}
          </button>
        </form>
      )}
      {creating && (
        <details className="ledger-extra">
          <summary>{t('Restore a ledger backup')}</summary>
          <label className="field-box">
            {t('Backup file')}
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => void restore(e.currentTarget)}
            />
            {!locked && (
              <small>
                {t('Adds a separate ledger. Existing ledgers stay unchanged.')}
              </small>
            )}
          </label>
          {locked && (
            <UnlockLoans
              key={locked}
              file={locked}
              reserved={items.map((x) => x.name)}
              restored={async (ledger) => {
                await show(ledger);
                unlock('');
                create(false);
              }}
              failed={() => {
                unlock('');
                reject(true);
              }}
            />
          )}
          {invalid && (
            <p role="alert">
              {t(
                'Could not restore. Choose a full ledger backup and check browser storage. Inventory and counter backups open from their own screens.',
              )}
            </p>
          )}
        </details>
      )}
      {failed && (
        <p role="alert">
          {t('Choose a unique name and allow browser storage.')}
        </p>
      )}
      <div className="ledger-list">
        {rows.map((x) => (
          <div key={x.key} data-sort={x.key}>
            <button
              onClick={() => {
                try {
                  x.open();
                } catch {
                  fail(true);
                }
              }}
            >
              <b>{x.name}</b>
              <small>{x.type} →</small>
            </button>
            {rows.length > 1 && <Handle whole name={x.name} move={move} />}
          </div>
        ))}
      </div>
      <small>
        {t(
          'Received a loan file? Open or create a ledger of the same type and currency, then choose Open record.',
        )}
      </small>
    </div>
  );
}
