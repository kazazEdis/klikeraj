import {Insights, Stocktake} from './Insights';
import {low} from './analytics';
import {Registers} from './Registers';
import {demo, inventories, inventoryId, switchInventory} from './inventories';
import {ItemList} from './ItemList';
import type {OwnerSession} from './useOwnerSession';
import {refreshOnAction} from './polling';
import {SyncStatus, useSheetCheck, changedTool} from './SyncStatus';
import {dailyBackup} from './safety';
import {reconcile as mergeChanges} from './reconcile';
import {Overview} from './Overview';
import Team, {pausedNote} from './Team';
import {AccessPanel} from './AccessPanel';
import {Labels, Scanner, Report, Directory, decodeTag} from './Field';
import {addressOf, fileAt} from './access';
import {catchUp, fileOffered} from './moves';
import {storeOf} from './shared';
import {fileTexts, sameItem, ShareFile, SharedFile} from './SharedFile';
import {client, configured, loadGoogle, signIn} from './google';
import {sessionRejected, sheetMissing} from './session';
import {pauseInventory} from '../login';
import {onSave} from '../records';
import {DriveStatus} from '../sync/DriveStatus';
import {schedule, useDrive} from '../sync/session';
import {ItemClashes, movedTo, Placement} from './DrivePanels';
import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {localDay} from '../model';
import {useUnsaved} from '../unsaved';
import {photoKeys, openLoans, type State, type Tool} from './register';
import {inventoryKey, readState, save, type Photos} from './storage';
import {ToolForm, Inspect, Log} from './Transactions';
import {Sheets, Files} from './Transfers';
import './equipment.css';

const Trial = lazy(() => import('./Trial'));
const actions = ['Scan QR', 'People', 'Shift report', 'QR labels'] as const;
type Panel =
  | {title: (typeof actions)[number]; tool?: undefined}
  | {
      title:
        | 'Analytics'
        | 'Stocktake'
        | 'Inventories'
        | 'Share'
        | 'Add list'
        | 'Add item'
        | 'Google Sheets'
        | 'Import & export';
      tool?: undefined;
    }
  | {title: 'History' | 'Edit item' | 'Check out' | 'Return'; tool: Tool};
const filters = [
  'All items',
  'Available',
  'Checked out',
  'On hold',
  'Retired',
  'Supplies',
] as const;

export default function Equipment(session: OwnerSession) {
  return new URLSearchParams(location.search).has('drivetest') ? (
    <Suspense fallback={null}>
      <Trial />
    </Suspense>
  ) : location.hash.startsWith('#team=') ? (
    <Team />
  ) : (
    <PersonalEquipment {...session} />
  );
}
function PersonalEquipment({
  token,
  updateToken,
  sessionMessage,
  expire,
  refuse,
  hint,
}: OwnerSession) {
  const {t, lang} = useLocale();
  const [data, set] = useState<State>();
  const [filter, choose] = useState<(typeof filters)[number]>('All items');
  const [search, find] = useState('');
  const [site, selectSite] = useState('');
  const [dueOnly, limitDue] = useState(false);
  const [install, offer] = useState<Event & {prompt?: () => Promise<void>}>();
  useEffect(() => {
    function capture(e: Event) {
      e.preventDefault();
      offer(e);
    }
    window.addEventListener('beforeinstallprompt', capture);
    return () => window.removeEventListener('beforeinstallprompt', capture);
  }, []);
  const [panel, show] = useState<Panel>();
  const typing =
    !!panel &&
    ['Add item', 'Edit item', 'Add list', 'Check out', 'Return'].includes(
      panel.title,
    );
  const unsaved = useUnsaved(typing, t('Discard what you typed?'));
  const drive = useDrive();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (configured && data?.link && !token)
      loadGoogle()
        .then(() => setReady(true))
        .catch(() => setReady(false));
  }, [data?.link, token]);
  function setToken(value: string) {
    updateToken(value);
    setSyncError('');
  }
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    readState()
      .then((value) => {
        set(value);
        if (new URLSearchParams(location.search).get('view') === 'analytics') {
          show({title: 'Analytics'});
          const url = new URL(location.href);
          url.searchParams.delete('view');
          history.replaceState(null, '', url);
        }
        if (location.hash.startsWith('#tag=')) {
          try {
            const tag = decodeTag(
              'https://klikeraj.com/inventory-tracker/' + location.hash,
              value,
            );
            if (!tag) {
              notify('This label belongs to another inventory.');
              return;
            }
            find(tag);
            const tool = value.tools.find((x) => x.tag === tag);
            if (tool)
              show({
                title: openLoans(value).has(tag)
                  ? 'Return'
                  : tool.hold || tool.asset?.quantity !== undefined
                    ? 'History'
                    : 'Check out',
                tool,
              });
          } catch {
            find('');
          }
        }
      })
      .catch(() => fail('Cannot open equipment storage on this device.'));
  }, []);
  useEffect(() => {
    if (panel) ref.current?.showModal();
  }, [panel]);
  // The Drive sync or another tab saved this inventory.
  useEffect(
    () =>
      onSave((key) => {
        if (key === inventoryKey(inventoryId) && !demo)
          readState()
            .then((latest) =>
              set((now) => (now?.revision === latest.revision ? now : latest)),
            )
            .catch(() => {});
      }),
    [],
  );
  const [syncing, sync] = useState(false);
  const [backupError, backupFailed] = useState(false);
  const [syncError, setSyncError] = useState('');
  const locked = useRef(false);
  const sheet = useSheetCheck(token, data?.link);
  const [notice, notify] = useState('');
  // Takes over what coworkers saved, and keeps the owner's pending changes.
  async function newest(from: State, link: NonNullable<State['link']>) {
    const result = await catchUp(token, {...from, link});
    if (!result) throw Error('Same item');
    return save(from, result.state, result.photos);
  }
  async function refresh(
    background = false,
    button?: EventTarget,
  ): Promise<State | undefined> {
    if (!data?.link || !token || !navigator.onLine) return data;
    if (locked.current) return;
    const snapshot = data;
    const link = data.link;
    locked.current = true;
    sync(true);
    try {
      const latest = await readState();
      if (latest.revision !== snapshot.revision) {
        set(latest);
        notify('Register updated. Check the latest handoff.');
        return;
      }
      await storeOf(link).check?.(token, link);
      const changed = (await sheet.read(button)) !== link.version;
      let next = snapshot;
      if (changed && link.place && snapshot.dirty) {
        next = await newest(snapshot, link);
        set(next);
      } else if (changed) {
        const remote = await storeOf(link).pull(
          token,
          link.id,
          snapshot.dirty ? undefined : snapshot,
        );
        if (snapshot.dirty) {
          const result = mergeChanges(snapshot, remote);
          if (!result.merged) throw Error('Conflict');
          next = await save(snapshot, result.merged, remote.photos);
        } else {
          next = await save(
            snapshot,
            {...snapshot, ...remote.data, link: remote.link},
            remote.photos,
          );
        }
        set(next);
      }
      if (next.dirty) {
        const updated = await (async () => {
          for (let attempt = 1; ; attempt++) {
            try {
              return await storeOf(link).publish(token, next);
            } catch (e) {
              const again =
                link.place && attempt < 4 && e instanceof Error && next.link;
              if (!again || e.message !== 'Conflict') throw e;
              next = await newest(next, next.link!);
              set(next);
              if (!next.dirty) return next.link!;
            }
          }
        })();
        next = await save(next, {...next, link: updated, dirty: false});
        set(next);
      } else if (background && !changed) {
        try {
          await dailyBackup(token, snapshot);
          backupFailed(false);
        } catch {
          backupFailed(true);
        }
      }
      sheet.checked();
      setSyncError('');
      return next;
    } catch (e) {
      const reason = e instanceof Error ? e.message : '';
      if (reason === '401' && (await sessionRejected(token, link.id))) {
        expire();
        return;
      }
      if (
        reason === '404' &&
        (await sheetMissing(token, link.id)) &&
        refuse(link.place ? fileTexts['404'] : undefined)
      )
        return;
      setSyncError(
        reason === 'Same item'
          ? sameItem
          : reason === 'Moved'
            ? fileTexts.Moved
            : reason === 'Conflict'
              ? link.place
                ? fileTexts.Conflict
                : 'The sheet changed. Back up your work and load the latest sheet.'
              : reason === 'Paused'
                ? pausedNote
                : 'Sync paused. Check your connection or sign in again.',
      );
    } finally {
      locked.current = false;
      sync(false);
    }
  }
  useEffect(() => {
    if (!token || !data?.link || panel || busy) return;
    return refreshOnAction(() => refresh(true), data.dirty);
  }, [data, token, panel, busy]);
  useEffect(() => {
    // Revalidate the saved link after either sign-in entry point.
    if (token && data?.link && (!panel || panel.title === 'Google Sheets'))
      void refresh();
  }, [token, data !== undefined]);
  // The header shows one status for everything the login syncs.
  const paused = !!data?.link && (!token || !!syncError);
  useEffect(() => {
    pauseInventory(paused);
    return () => pauseInventory(false);
  }, [paused]);
  function close() {
    show(undefined);
    fail('');
  }
  function run(
    action: () => Promise<void>,
    failure = 'Could not save. Check device storage and try again.',
    texts: Record<string, string> = {},
  ) {
    wait(true);
    fail('');
    action()
      .catch(async (e) => {
        const rejected =
          e?.message === '401' &&
          (await sessionRejected(token, data?.link?.id));
        if (rejected) expire();
        const message: Record<string, string> = {
          '401': rejected ? 'Google session expired. Sign in again.' : failure,
          '403':
            'Google denied access. Select the file in Drive and check that Sheets and Drive APIs are enabled.',
          '404':
            'File not available. Check the account and choose the spreadsheet in Google Drive.',
          'Stop sharing':
            'Choose Stop sharing under Google Drive first. Then restore the backup.',
          'Still shared':
            'Remove employee access in Share first. Coworkers could otherwise keep saving in the old place. Invite them again after the move.',
          Paused: pausedNote,
          'Invalid URL': 'Paste a Google Sheets link or spreadsheet ID.',
          Layout:
            'Cannot read this Inventory tab. Check the headers or create a private spreadsheet. No existing tab was replaced.',
          Cancelled: 'Selection cancelled.',
          'Wrong file': 'Select the spreadsheet from the pasted link.',
          '429': 'Google is busy. Wait a minute and try again.',
          ...(data?.link?.place && fileTexts),
          ...texts,
        };
        fail(
          message[e?.message] ??
            (e?.message === 'Owner only'
              ? 'Only the owner can load a personal copy. Use your employee link.'
              : e?.message === 'Stale'
                ? 'This register changed in another tab. Reload before editing.'
                : e?.message === 'Conflict'
                  ? 'The sheet changed. Back up your work and load the latest sheet.'
                  : failure),
        );
      })
      .finally(() => wait(false));
  }
  if (!data) return <p role="status">{t(error || 'Loading…')}</p>;
  const current = data;
  async function commit(next: State, photos?: Photos) {
    const saved = await save(current, next, photos);
    set(saved);
    setSyncError('');
    close();
    choose('All items');
    find('');
    selectSite('');
    limitDue(false);
  }
  async function begin(next: Panel, button?: EventTarget) {
    notify('');
    const fresh = await refresh(false, button);
    if (!fresh) {
      if (panel) close();
      return;
    }
    if (!next.tool) {
      show(next);
      return;
    }
    const tag = next.tool.tag;
    const updated = fresh.tools.find((x) => x.tag === tag);
    if (
      !updated ||
      (next.title !== 'History' && changedTool(current, fresh, tag))
    ) {
      close();
      notify('This item changed. Review its latest status before continuing.');
      return;
    }
    show({...next, tool: updated});
  }
  const props = {data, commit, run};
  const open = openLoans(data);
  const status = (tool: Tool) =>
    tool.reason === 'Retired'
      ? 'Retired'
      : tool.asset?.quantity !== undefined
        ? 'Supplies'
        : open.has(tool.tag)
          ? 'Checked out'
          : tool.hold
            ? 'On hold'
            : 'Available';
  const sites = [...new Set(data.tools.map((x) => x.site).filter(Boolean))];
  const today = localDay();
  const due = (x: Tool) => !!x.due && x.due <= today;
  const pending = data.dirty
    ? (data.rows?.length ?? 0) - (data.link?.count ?? 0)
    : 0;
  const mediaPending = data.link
    ? photoKeys(data).filter((key) => !data.link?.files[key]).length
    : 0;
  const registerName = demo
    ? t('Sample inventory')
    : inventories().find((x) => x.id === inventoryId)?.name ||
      t('Main inventory');
  const tools = data.tools.filter(
    (x) =>
      (!site || site === x.site) &&
      (!dueOnly || due(x)) &&
      (filter === 'All items'
        ? x.reason !== 'Retired'
        : status(x) === filter) &&
      [
        x.tag,
        x.model,
        x.serial,
        x.category,
        x.asset?.manufacturer,
        x.asset?.subcategory,
        x.asset?.kit,
        x.asset?.reserved,
        x.site,
        x.reason && t(x.reason),
        open.get(x.tag)?.worker,
      ]
        .join(' ')
        .toLocaleLowerCase(lang)
        .includes(search.trim().toLocaleLowerCase(lang)),
  );
  const tool = panel?.tool;
  const suggested = drive.inventories[inventoryId]?.sheet;
  // Shared through a file, here or on the owner's other device.
  const moved = movedTo(addressOf(data.link), drive.inventories[inventoryId]);
  const inFile = !!data.link?.place || !!fileAt(moved);
  const last = new Map(data.loans.map((l) => [l.tag, l]));
  return (
    <div className="equipment">
      <div className="eq-heading">
        <div>
          <a href={lang === 'hr' ? '/hr/ledgers/' : '/ledgers/'}>
            ← {t('Ledgers')}
          </a>
          <h1>{registerName}</h1>
          {!data.link && !demo && !drive.account && (
            <small role="status">{t('Saved on this device')}</small>
          )}
        </div>
        <div className="eq-buttons">
          {!demo && (
            <>
              <button disabled={syncing} onClick={() => show({title: 'Share'})}>
                <Icon name="share" />
                {t('Share')}
              </button>
              <button
                disabled={syncing}
                onClick={() => show({title: 'Import & export'})}
              >
                <Icon name="export" />
                {t('Import & export')}
              </button>
              {(data.link || !drive.account || inFile) && (
                <button
                  disabled={syncing}
                  onClick={() => show({title: 'Google Sheets'})}
                >
                  <Icon name="sheet" />
                  {t(inFile ? 'Google Drive' : 'Google Sheets')}
                </button>
              )}
            </>
          )}
          {!!data.tools.length && (
            <button
              className="primary"
              disabled={syncing}
              onPointerDown={sheet.prepare}
              onClick={(e) => void begin({title: 'Add item'}, e.currentTarget)}
            >
              <Icon name="plus" />
              {t('Add item')}
            </button>
          )}
        </div>
      </div>
      <div className="register-bar">
        <button
          disabled={busy || syncing}
          onClick={() => show({title: 'Inventories'})}
        >
          {registerName} ▾
        </button>
        <button disabled={syncing} onClick={() => show({title: 'Analytics'})}>
          {t('Analytics')}
        </button>
        {!!data.tools.length && (
          <button
            disabled={syncing}
            onClick={(e) => void begin({title: 'Stocktake'}, e.currentTarget)}
          >
            {t('Stocktake')}
          </button>
        )}
      </div>
      {demo && (
        <small>
          {t(
            'Practice locally. Sample changes clear when you leave this screen.',
          )}
        </small>
      )}
      {!demo && !data.link && <DriveStatus />}
      {!demo && (
        <Placement
          link={addressOf(data.link)}
          known={drive.inventories[inventoryId]}
          open={() => show({title: 'Google Sheets'})}
        />
      )}
      {!demo && !data.link && (
        <ItemClashes
          data={data}
          busy={busy || drive.busy}
          choose={(next, shared) =>
            run(async () => {
              set(await save(current, next, undefined, shared));
              schedule(0);
            })
          }
        />
      )}
      {data.link && (
        <SyncStatus
          link={data.link}
          owner
          time={sheet.time}
          signedIn={!!token}
          online={online}
          busy={syncing || busy}
          error={token ? syncError : sessionMessage}
          pending={data.dirty ? Math.max(1, pending) : 0}
          images={mediaPending}
          refresh={() => {
            notify('');
            if (token) void refresh();
            else if (ready) {
              wait(true);
              const {resume, account} = hint();
              signIn(client, resume, account)
                .then(setToken)
                .catch(() => show({title: 'Google Sheets'}))
                .finally(() => wait(false));
            } else show({title: 'Google Sheets'});
          }}
        />
      )}
      {notice && <p role="status">{t(notice)}</p>}
      {backupError && (
        <p role="alert">
          {t(
            'Drive backup failed. Export a local backup and check storage and permissions.',
          )}
        </p>
      )}
      <div className="field-actions">
        {!!data.tools.length && (
          <button
            disabled={syncing}
            onPointerDown={sheet.prepare}
            onClick={(e) => void begin({title: 'Add list'}, e.currentTarget)}
          >
            {t('Add list')}
          </button>
        )}
        {actions.map(
          (title, i) =>
            (!demo || title !== 'People') &&
            (data.tools.length > 0 || title === 'People') && (
              <button
                key={title}
                className={i === 0 ? 'scan' : ''}
                disabled={syncing}
                onClick={() => show({title})}
              >
                <Icon name={(['focus', 'list', 'log', 'grid'] as const)[i]} />
                {t(title)}
              </button>
            ),
        )}
      </div>
      {install && (
        <button
          onClick={() => {
            void install.prompt?.();
            offer(undefined);
          }}
        >
          {t('Install app')}
        </button>
      )}
      {!!data.tools.length && (
        <Overview
          data={data}
          select={(tag) => {
            choose('All items');
            selectSite('');
            limitDue(false);
            find(tag);
          }}
        />
      )}
      {!!data.tools.length && (
        <div className="eq-filters">
          {filters
            .filter(
              (f) =>
                !['Retired', 'Supplies'].includes(f) ||
                data.tools.some((x) => status(x) === f),
            )
            .map((f) => (
              <button
                key={f}
                aria-pressed={f === filter}
                onClick={() => choose(f)}
              >
                <b>
                  {f === 'All items'
                    ? data.tools.filter((x) => x.reason !== 'Retired').length
                    : data.tools.filter((x) => status(x) === f).length}
                </b>
                {t(f)}
              </button>
            ))}
        </div>
      )}
      {!data.tools.length ? (
        <div className="eq-empty">
          <Icon name="box" size={40} />
          <h2>{t('What do you lend out?')}</h2>
          <p>
            {t(
              'Add a book, laptop, camera or tool. Track who has it, when it’s due and how it looks on return.',
            )}
          </p>
          <div className="start-items">
            <button
              className="primary"
              disabled={syncing}
              onPointerDown={sheet.prepare}
              onClick={(e) => void begin({title: 'Add item'}, e.currentTarget)}
            >
              <Icon name="plus" />
              {t('Add item')}
            </button>
            <button
              disabled={syncing}
              onPointerDown={sheet.prepare}
              onClick={(e) => void begin({title: 'Add list'}, e.currentTarget)}
            >
              {t('Add list')}
            </button>
            {!demo && (
              <button
                disabled={syncing}
                onClick={() => show({title: 'Import & export'})}
              >
                {t('Import items from CSV')}
              </button>
            )}
          </div>
          {!demo && (
            <button onClick={() => switchInventory('demo')}>
              {t('Try sample inventory')}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="row field-filter">
            {sites.length > 0 && (
              <select
                aria-label={t('Location')}
                value={site}
                onChange={(e) => selectSite(e.target.value)}
              >
                <option value="">{t('All locations')}</option>
                {sites.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            )}
            {data.tools.some(due) && (
              <button aria-pressed={dueOnly} onClick={() => limitDue(!dueOnly)}>
                {t('Inspection due')} · {data.tools.filter(due).length}
              </button>
            )}
          </div>
          <label className="eq-search">
            <Icon name="search" />
            <input
              type="search"
              value={search}
              onChange={(e) => find(e.target.value)}
              placeholder={t('Tag, name, serial or borrower')}
              aria-label={t('Search equipment')}
            />
          </label>
          <div className="eq-list">
            {!tools.length && <p>{t('No matching items.')}</p>}
            {tools.map((x) => {
              const loan = open.get(x.tag);
              const latest = last.get(x.tag);
              const action = loan
                ? 'Return'
                : x.hold || x.asset?.quantity !== undefined
                  ? 'Edit item'
                  : 'Check out';
              const earlier =
                loan && localDay(Date.parse(loan.out.time)) < localDay();
              return (
                <div className="eq-row" key={x.tag}>
                  <button
                    className="eq-name"
                    disabled={syncing}
                    onPointerDown={sheet.prepare}
                    onClick={(e) =>
                      void begin({title: 'History', tool: x}, e.currentTarget)
                    }
                  >
                    <span>#{x.tag}</span>
                    <div>
                      <b>{x.model}</b>
                      <small>
                        {[x.asset?.manufacturer, x.category, x.asset?.kit]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                      {x.asset?.quantity !== undefined && (
                        <small className={low(x) ? 'danger' : ''}>
                          {t(low(x) ? 'Low stock' : 'Quantity on hand')} ·{' '}
                          {x.asset.quantity}
                        </small>
                      )}
                      {x.asset?.reserved && x.asset.end! >= today && (
                        <small>
                          {t('Reserved for')} {x.asset.reserved} ·{' '}
                          {x.asset.start} – {x.asset.end}
                        </small>
                      )}
                      {x.asset?.warranty && (
                        <small
                          className={x.asset.warranty <= today ? 'danger' : ''}
                        >
                          {t('Warranty ends')} · {x.asset.warranty}
                        </small>
                      )}
                      {x.site && <small>{x.site}</small>}
                      {due(x) && (
                        <small className="danger">
                          {t('Inspection due')} · {x.due}
                        </small>
                      )}
                      <small>{x.serial || t('No serial number')}</small>
                    </div>
                  </button>
                  <div className="eq-status" data-status={status(x)}>
                    <b>{t(x.reason || status(x))}</b>
                    {loan?.out.expected && (
                      <small
                        className={loan.out.expected < today ? 'danger' : ''}
                      >
                        {t(
                          loan.out.expected < today
                            ? 'Overdue'
                            : 'Expected return',
                        )}{' '}
                        · {loan.out.expected}
                      </small>
                    )}
                    {loan ? (
                      <small>
                        {t('Held by')} {loan.worker} ·{' '}
                        {earlier ? t('Overnight') + ' · ' : ''}
                        {new Date(loan.out.time).toLocaleString(lang, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </small>
                    ) : (
                      latest?.back && (
                        <small>
                          {t('Returned')} · {t(latest.back.condition)}
                        </small>
                      )
                    )}
                  </div>
                  <button
                    className="eq-log"
                    disabled={syncing}
                    onPointerDown={sheet.prepare}
                    onClick={(e) =>
                      void begin({title: 'History', tool: x}, e.currentTarget)
                    }
                    aria-label={t('History') + ' ' + x.tag}
                  >
                    <Icon name="history" />
                  </button>
                  <button
                    className={loan ? 'eq-return' : 'eq-issue'}
                    disabled={syncing}
                    onPointerDown={sheet.prepare}
                    onClick={(e) =>
                      void begin({title: action, tool: x}, e.currentTarget)
                    }
                  >
                    {t(action)}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
      {panel && (
        <dialog
          ref={ref}
          aria-label={t(panel.title)}
          onCancel={(e) => {
            if (busy || syncing || !unsaved.confirmLeave()) e.preventDefault();
            else close();
          }}
        >
          <section
            key={panel.title}
            onChange={typing ? unsaved.mark : undefined}
          >
            <div className="row">
              <h2>
                {t(
                  panel.title === 'Google Sheets' && inFile
                    ? 'Google Drive'
                    : panel.title,
                )}
              </h2>
              <button
                disabled={busy || syncing}
                onClick={() => unsaved.confirmLeave() && close()}
                aria-label={t('Close')}
              >
                <Icon name="close" />
              </button>
            </div>
            {tool && (
              <strong>
                #{tool.tag} · {tool.model}
              </strong>
            )}
            <fieldset disabled={busy || syncing}>
              {panel.title === 'Inventories' && <Registers />}
              {panel.title === 'Analytics' && <Insights data={data} />}
              {panel.title === 'Stocktake' && <Stocktake data={data} />}
              {panel.title === 'Scan QR' && (
                <Scanner
                  data={data}
                  select={(tag) => {
                    const tool = data.tools.find(
                      (x) => x.tag.toUpperCase() === tag.toUpperCase(),
                    );
                    if (!tool) return false;
                    void begin({
                      title: open.has(tool.tag)
                        ? 'Return'
                        : tool.hold || tool.asset?.quantity !== undefined
                          ? 'History'
                          : 'Check out',
                      tool,
                    });
                    return true;
                  }}
                />
              )}
              {panel.title === 'Shift report' && <Report data={data} />}
              {panel.title === 'People' && (
                <Directory
                  data={data}
                  find={(n) => {
                    selectSite('');
                    limitDue(false);
                    choose('Checked out');
                    find(n);
                    close();
                  }}
                />
              )}
              {panel.title === 'QR labels' && <Labels data={data} />}
              {(panel.title === 'Add item' || panel.title === 'Edit item') && (
                <ToolForm {...props} tool={tool} />
              )}
              {tool &&
                (panel.title === 'Return' || panel.title === 'Check out') && (
                  <Inspect {...props} token={token} tool={tool} />
                )}
              {tool && panel.title === 'History' && (
                <Log
                  tool={tool}
                  data={data}
                  prepare={sheet.prepare}
                  edit={(button) =>
                    void begin({title: 'Edit item', tool}, button)
                  }
                />
              )}
              {panel.title === 'Add list' && <ItemList {...props} />}
              {!demo && panel.title === 'Import & export' && (
                <Files {...props} />
              )}
              {panel.title === 'Share' &&
                (data.link && token ? (
                  <AccessPanel link={data.link} token={token} run={run} />
                ) : fileOffered && !data.link && !moved ? (
                  <ShareFile
                    {...props}
                    {...{token, setToken, hint}}
                    name={registerName}
                  />
                ) : inFile ? (
                  <SharedFile
                    {...props}
                    {...{token, setToken, hint, moved}}
                    drive={!!drive.account}
                  />
                ) : (
                  <>
                    <p>
                      {t(
                        drive.account && !data.link
                          ? 'To work with coworkers, move this inventory to a Google Sheet. It then syncs through the sheet instead of your Drive folder.'
                          : 'Connect your register to Google Sheets, then open Share to manage employee access.',
                      )}
                    </p>
                    <button
                      className="primary"
                      onClick={() => show({title: 'Google Sheets'})}
                    >
                      {t('Google Sheets')}
                    </button>
                  </>
                ))}
              {panel.title === 'Google Sheets' && (
                <>
                  {data.link && token && (
                    <SyncStatus
                      link={data.link}
                      time={sheet.time}
                      online={online}
                      busy={syncing}
                      error={syncError}
                      pending={data.dirty ? Math.max(1, pending) : 0}
                      images={mediaPending}
                      refresh={() => void refresh()}
                    />
                  )}
                  {inFile && (
                    <SharedFile
                      {...props}
                      {...{token, setToken, hint, moved}}
                      drive={!!drive.account}
                    />
                  )}
                  {fileOffered &&
                    data.link &&
                    !inFile &&
                    moved === undefined && (
                      <ShareFile
                        {...props}
                        {...{token, setToken, hint}}
                        name={registerName}
                      />
                    )}
                  {!inFile && (
                    <Sheets
                      {...props}
                      token={token}
                      setToken={setToken}
                      hint={hint}
                      drive={!!drive.account}
                      suggested={suggested}
                      moved={moved}
                    />
                  )}
                </>
              )}
            </fieldset>
            {syncing && <small role="status">{t('Syncing…')}</small>}
            {busy && <small role="status">{t('Working…')}</small>}
            {error && <p role="alert">{t(error)}</p>}
          </section>
        </dialog>
      )}
    </div>
  );
}
