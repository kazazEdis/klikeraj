import {dailyBackup} from './safety';
import {reconcile as mergeChanges} from './reconcile';
import {Overview} from './Overview';
import Team from './Team';
import {AccessPanel} from './AccessPanel';
import {Labels, Scanner, Report, Directory} from './Field';
import {publish, pull, version} from './google';
import {useEffect, useRef, useState} from 'react';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {localDay} from '../model';
import {photoKeys, openLoans, type State, type Tool} from './register';
import {readState, save, type Photos} from './storage';
import {ToolForm, Inspect, Log} from './Transactions';
import {Sheets, Files} from './Transfers';
import './equipment.css';

const actions = ['Scan QR', 'People', 'Shift report', 'QR labels'] as const;
type Panel =
  | {title: (typeof actions)[number]; tool?: undefined}
  | {
      title: 'Share' | 'Add tool' | 'Google Sheets' | 'Import & export';
      tool?: undefined;
    }
  | {title: 'History' | 'Edit tool' | 'Check out' | 'Return'; tool: Tool};
const filters = ['All tools', 'Available', 'Checked out', 'On hold'] as const;

export default function Equipment() {
  return location.hash.startsWith('#team=') ? <Team /> : <PersonalEquipment />;
}
function PersonalEquipment() {
  const {t, lang} = useLocale();
  const [data, set] = useState<State>();
  const [filter, choose] = useState<(typeof filters)[number]>('All tools');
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
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [token, setToken] = useState('');
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => setToken(''), 55 * 60000);
    return () => clearTimeout(timer);
  }, [token]);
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
        if (location.hash.startsWith('#tag=')) {
          try {
            const tag = decodeURIComponent(location.hash.slice(5));
            find(tag);
            const tool = value.tools.find((x) => x.tag === tag);
            if (tool)
              show({
                title: openLoans(value).has(tag)
                  ? 'Return'
                  : tool.hold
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
  const [syncing, sync] = useState(false);
  const [backupError, backupFailed] = useState(false);
  const [syncError, setSyncError] = useState('');
  const locked = useRef(false);
  useEffect(() => {
    if (!token || !data?.link || panel || busy) return;
    const snapshot = data;
    const link = data.link;
    async function reconcile() {
      if (locked.current || !navigator.onLine || document.hidden) return;
      locked.current = true;
      sync(true);
      try {
        const latest = await readState();
        if (latest.revision !== snapshot.revision) {
          set(latest);
          return;
        }
        if (snapshot.dirty) {
          if ((await version(token, link.id)) !== link.version) {
            const remote = await pull(token, link.id);
            const result = mergeChanges(snapshot, remote);
            if (!result.merged) throw Error('Conflict');
            set(await save(snapshot, result.merged, remote.photos));
            return;
          }
          const updated = await publish(token, snapshot);
          set(await save(snapshot, {...snapshot, link: updated, dirty: false}));
        } else if ((await version(token, link.id)) !== link.version) {
          const incoming = await pull(token, link.id, snapshot);
          set(
            await save(
              snapshot,
              {...snapshot, ...incoming.data, link: incoming.link},
              incoming.photos,
            ),
          );
        } else {
          try {
            await dailyBackup(token, snapshot);
            backupFailed(false);
          } catch {
            backupFailed(true);
          }
        }
        setSyncError('');
      } catch (e) {
        const reason = e instanceof Error ? e.message : '';
        if (reason === '401') {
          setToken('');
          show({title: 'Google Sheets'});
        }
        setSyncError(
          reason === 'Conflict'
            ? 'The sheet changed. Back up your work and load the latest sheet.'
            : 'Sync paused. Check your connection or sign in again.',
        );
      } finally {
        locked.current = false;
        sync(false);
      }
    }
    const timer = setTimeout(reconcile, 600);
    const poll = setInterval(reconcile, 30000);
    window.addEventListener('online', reconcile);
    document.addEventListener('visibilitychange', reconcile);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener('online', reconcile);
      document.removeEventListener('visibilitychange', reconcile);
    };
  }, [data, token, panel, busy]);
  function close() {
    show(undefined);
    fail('');
  }
  function run(
    action: () => Promise<void>,
    failure = 'Could not save. Check device storage and try again.',
  ) {
    wait(true);
    fail('');
    action()
      .catch((e) => {
        if (e?.message === '401') setToken('');
        const message: Record<string, string> = {
          '401': 'Google session expired. Sign in again.',
          '403':
            'Google denied access. Select the file in Drive and check that Sheets and Drive APIs are enabled.',
          '404':
            'File not available. Check the account and choose the spreadsheet in Google Drive.',
          'Invalid URL': 'Paste a Google Sheets link or spreadsheet ID.',
          Layout:
            'Cannot read this Inventory tab. Check the headers or create a private spreadsheet. No existing tab was replaced.',
          Cancelled: 'Selection cancelled.',
          'Wrong file': 'Select the spreadsheet from the pasted link.',
          '429': 'Google is busy. Wait a minute and try again.',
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
    choose('All tools');
    find('');
    selectSite('');
    limitDue(false);
  }
  const props = {data, commit, run};
  const open = openLoans(data);
  const status = (tool: Tool) =>
    open.has(tool.tag) ? 'Checked out' : tool.hold ? 'On hold' : 'Available';
  const sites = [...new Set(data.tools.map((x) => x.site).filter(Boolean))];
  const today = localDay();
  const due = (x: Tool) => !!x.due && x.due <= today;
  const pending = data.dirty
    ? (data.rows?.length ?? 0) - (data.link?.count ?? 0)
    : 0;
  const mediaPending = data.link
    ? photoKeys(data).filter((key) => !data.link?.files[key]).length
    : 0;
  const tools = data.tools.filter(
    (x) =>
      (!site || site === x.site) &&
      (!dueOnly || due(x)) &&
      (filter === 'All tools' || status(x) === filter) &&
      [
        x.tag,
        x.model,
        x.serial,
        x.site,
        x.reason && t(x.reason),
        open.get(x.tag)?.worker,
      ]
        .join(' ')
        .toLocaleLowerCase(lang)
        .includes(search.trim().toLocaleLowerCase(lang)),
  );
  const tool = panel?.tool;
  const last = new Map(data.loans.map((l) => [l.tag, l]));
  return (
    <div className="equipment">
      <div className="eq-heading">
        <div>
          <a href={lang === 'hr' ? '/hr/' : '/'}>← {t('Counters')}</a>
          <h1>{t('Equipment checkout')}</h1>
          <small role="status">
            {t('Saved on this device')}
            {data.link &&
              ' · ' +
                t(
                  syncing
                    ? 'Syncing…'
                    : !online
                      ? 'Offline'
                      : !token
                        ? 'Sign in to resume sync'
                        : syncError || 'Auto-sync on',
                )}
            {data.link && data.dirty
              ? ' · ' +
                t('Sheet update pending') +
                ' (' +
                Math.max(1, pending) +
                ')'
              : ''}
            {mediaPending > 0 &&
              ' · ' + t('Pending images') + ' (' + mediaPending + ')'}
          </small>
        </div>
        <div className="eq-buttons">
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
          <button
            disabled={syncing}
            onClick={() => show({title: 'Google Sheets'})}
          >
            <Icon name="sheet" />
            {t('Google Sheets')}
          </button>
          <button
            className="primary"
            disabled={syncing}
            onClick={() => show({title: 'Add tool'})}
          >
            <Icon name="plus" />
            {t('Add tool')}
          </button>
        </div>
      </div>
      {data.link && (
        <a
          href={
            'https://docs.google.com/spreadsheets/d/' + data.link.id + '/edit'
          }
          rel="noreferrer"
          target="_blank"
        >
          {t('Open spreadsheet')} ↗
        </a>
      )}
      {backupError && (
        <p role="alert">
          {t(
            'Drive backup failed. Export a local backup and check storage and permissions.',
          )}
        </p>
      )}
      <div className="field-actions">
        {actions.map((title, i) => (
          <button
            key={title}
            className={i === 0 ? 'scan' : ''}
            disabled={syncing || (title === 'QR labels' && !data.tools.length)}
            onClick={() => show({title})}
          >
            <Icon name={(['focus', 'list', 'log', 'grid'] as const)[i]} />
            {t(title)}
          </button>
        ))}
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
            choose('All tools');
            selectSite('');
            limitDue(false);
            find(tag);
          }}
        />
      )}
      {data.link && (
        <small>
          {t('Last transfer')} ·{' '}
          {new Date(data.link.synced).toLocaleString(lang)}
        </small>
      )}
      <div className="eq-filters">
        {filters.map((f) => (
          <button key={f} aria-pressed={f === filter} onClick={() => choose(f)}>
            <b>
              {f === 'All tools'
                ? data.tools.length
                : data.tools.filter((x) => status(x) === f).length}
            </b>
            {t(f)}
          </button>
        ))}
      </div>
      {!data.tools.length ? (
        <div className="eq-empty">
          <Icon name="box" size={40} />
          <h2>{t('Start your equipment register')}</h2>
          <p>
            {t(
              'Give each tool a tag. Record who takes it and compare photos when it comes back.',
            )}
          </p>
          <button
            className="primary"
            disabled={syncing}
            onClick={() => show({title: 'Import & export'})}
          >
            {t('Import tools from CSV')}
          </button>
        </div>
      ) : (
        <>
          <div className="row field-filter">
            {sites.length > 0 && (
              <select
                aria-label={t('Site')}
                value={site}
                onChange={(e) => selectSite(e.target.value)}
              >
                <option value="">{t('All sites')}</option>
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
              placeholder={t('Tag, model, serial or worker')}
              aria-label={t('Search equipment')}
            />
          </label>
          <div className="eq-list">
            {!tools.length && <p>{t('No matching tools.')}</p>}
            {tools.map((x) => {
              const loan = open.get(x.tag);
              const latest = last.get(x.tag);
              const action = loan
                ? 'Return'
                : x.hold
                  ? 'Edit tool'
                  : 'Check out';
              const earlier =
                loan && localDay(Date.parse(loan.out.time)) < localDay();
              return (
                <div className="eq-row" key={x.tag}>
                  <button
                    className="eq-name"
                    disabled={syncing}
                    onClick={() => show({title: 'History', tool: x})}
                  >
                    <span>#{x.tag}</span>
                    <div>
                      <b>{x.model}</b>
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
                    onClick={() => show({title: 'History', tool: x})}
                    aria-label={t('History') + ' ' + x.tag}
                  >
                    <Icon name="history" />
                  </button>
                  <button
                    className={loan ? 'eq-return' : 'eq-issue'}
                    disabled={syncing}
                    onClick={() => show({title: action, tool: x})}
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
            if (busy) e.preventDefault();
            else close();
          }}
        >
          <section key={panel.title}>
            <div className="row">
              <h2>{t(panel.title)}</h2>
              <button disabled={busy} onClick={close} aria-label={t('Close')}>
                <Icon name="close" />
              </button>
            </div>
            {tool && (
              <strong>
                #{tool.tag} · {tool.model}
              </strong>
            )}
            <fieldset disabled={busy}>
              {panel.title === 'Scan QR' && (
                <Scanner
                  select={(tag) => {
                    const tool = data.tools.find(
                      (x) => x.tag.toUpperCase() === tag.toUpperCase(),
                    );
                    if (!tool) return false;
                    show({
                      title: open.has(tool.tag)
                        ? 'Return'
                        : tool.hold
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
              {panel.title === 'QR labels' && <Labels tools={data.tools} />}
              {(panel.title === 'Add tool' || panel.title === 'Edit tool') && (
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
                  edit={() => show({title: 'Edit tool', tool})}
                />
              )}
              {panel.title === 'Import & export' && <Files {...props} />}
              {panel.title === 'Share' &&
                (data.link && token ? (
                  <AccessPanel link={data.link} token={token} run={run} />
                ) : (
                  <>
                    <p>
                      {t(
                        'Connect your register to Google Sheets, then open Share to manage employee access.',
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
                <Sheets {...props} token={token} setToken={setToken} />
              )}
            </fieldset>
            {busy && <small role="status">{t('Working…')}</small>}
            {error && <p role="alert">{t(error)}</p>}
          </section>
        </dialog>
      )}
    </div>
  );
}
