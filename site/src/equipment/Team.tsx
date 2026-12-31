import {refreshOnAction} from './polling';
import {SyncStatus, useSheetCheck, changedTool} from './SyncStatus';
import {useEffect, useRef, useState} from 'react';
import {useLocale} from '../locale';
import {localDay} from '../model';
import Icon from '../Icon';
import {inspectResource, teamLink, type Resources} from './access';
import {
  client,
  configured,
  loadGoogle,
  signIn,
  publish,
  pull,
  version,
} from './google';
import {openLoans, type State, type Tool} from './register';
import {reconcile} from './reconcile';
import {evolve, project} from './history';
import {TeamMode} from './Media';
import {Scanner} from './Field';
import {Inspect} from './Transactions';
import {pickerEnabled, selectResource} from './picker';
import type {Photos} from './storage';

async function verify(token: string, link: Resources) {
  await Promise.all([
    inspectResource(token, link.id, 'id'),
    inspectResource(token, link.folder, 'folder'),
  ]);
}

async function openTeam(token: string, link: Resources) {
  const incoming = await pull(token, link.id, undefined, link.folder);
  return {...incoming.data, link: incoming.link, dirty: false, revision: ''};
}

export default function Team() {
  const {t} = useLocale();
  const [resources] = useState(() => {
    try {
      return teamLink(location.hash);
    } catch {
      return null;
    }
  });
  const [ready, setReady] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [token, setToken] = useState('');
  const [need, pick] = useState<keyof Resources>();
  const [data, set] = useState<State>();
  const sheet = useSheetCheck(token, data?.link);
  const [tool, choose] = useState<Tool>();
  const [scan, scanning] = useState(false);
  const [filter, filterBy] = useState<'Check out' | 'Return'>();
  const [query, find] = useState('');
  const [notice, notify] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);

  function close() {
    choose(undefined);
    scanning(false);
    fail('');
  }
  function lock(reason: string) {
    generation.current++;
    setToken('');
    set(undefined);
    filterBy(undefined);
    find('');
    notify('');
    pick(undefined);
    wait(false);
    close();
    fail(reason);
  }
  useEffect(() => {
    if (!resources || !configured) return;
    loadGoogle()
      .then(() => setReady(true))
      .catch(() => fail('Could not load Google. Check your connection.'));
    const offline = () => lock('Offline. Sign in again to check access.');
    const leave = () => lock('');
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', leave);
    return () => {
      generation.current++;
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', leave);
    };
  }, [resources]);
  useEffect(() => {
    if (tool || scan) dialog.current?.showModal();
  }, [tool, scan]);

  useEffect(() => {
    if (!token) return;
    const expires = Date.now() + 55 * 60000;
    let idle = Date.now() + 10 * 60000;
    function check() {
      if (Date.now() >= Math.min(idle, expires))
        lock('Session expired. Sign in again.');
    }
    function activity() {
      check();
      idle = Date.now() + 10 * 60000;
    }
    const timer = setInterval(check, 5000);
    window.addEventListener('focus', check);
    window.addEventListener('pointerdown', activity, true);
    window.addEventListener('keydown', activity, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('pointerdown', activity, true);
      window.removeEventListener('keydown', activity, true);
    };
  }, [token]);
  // Shared registers never enter the personal IndexedDB or its recovery points.
  useEffect(() => {
    if (!token || !data?.link || !resources || busy) return;
    const link = data.link;
    let live = true;
    async function check() {
      try {
        await verify(token, link);
        if (!live || document.hidden) return;
        const changed = (await version(token, link.id)) !== link.version;
        if (!live || document.hidden || tool) return;
        if (!changed) {
          sheet.checked();
          return;
        }
        const next = await openTeam(token, link);
        if (live) {
          close();
          set(next);
          notify('Register updated. Check the latest handoff.');
        }
      } catch {
        if (live)
          lock('Access unavailable. Sign in again or contact the owner.');
      }
    }
    const stop = refreshOnAction(check);
    return () => {
      live = false;
      stop();
    };
  }, [token, data, resources, busy, tool]);

  function run(
    action: () => Promise<void>,
    failure = 'Could not save this handoff. Check your connection.',
  ) {
    const id = generation.current;
    wait(true);
    fail('');
    notify('');
    action()
      .catch((e) => {
        if (id !== generation.current) return;
        if (['401', '403', '404', 'Conflict'].includes(e?.message))
          lock(
            e.message === 'Conflict'
              ? 'Register changed. Sign in again and check the latest handoff.'
              : 'Access unavailable. Sign in again or contact the owner.',
          );
        else fail(failure);
      })
      .finally(() => {
        if (id === generation.current) wait(false);
      });
  }

  async function connect() {
    if (!resources) return;
    const id = generation.current;
    const access = token || (await signIn(client));
    if (id !== generation.current) return;
    setToken(access);
    if (need) await selectResource(access, resources[need], need === 'folder');
    for (const key of ['id', 'folder'] as const) {
      try {
        await inspectResource(access, resources[key], key);
      } catch (e) {
        if (id !== generation.current) return;
        if (e instanceof Error && ['403', '404'].includes(e.message)) {
          if (!pickerEnabled) {
            lock(
              'Check your invitation and account. Google Picker is unavailable on this site.',
            );
            return;
          }
          if (need !== key) {
            pick(key);
            return;
          }
        }
        throw e;
      }
    }
    const view = await openTeam(access, resources);
    if (id === generation.current) {
      pick(undefined);
      set(view);
    }
  }

  if (!resources || !configured)
    return (
      <p role="alert">
        {t('Invalid invitation or Google sign-in unavailable.')}
      </p>
    );
  if (!data?.link || !token)
    return (
      <div className="eq-empty team-start">
        <Icon name="box" size={40} />
        <h1>{t('Employee access')}</h1>
        <p>
          {t(
            'Use the Google account invited by the owner. This register requires an internet connection.',
          )}
        </p>
        <button
          className="primary"
          disabled={!ready || busy}
          onClick={() =>
            run(
              connect,
              'Could not open the invitation. Check your account and permissions.',
            )
          }
        >
          {t(
            need === 'folder'
              ? 'Select photo folder'
              : need === 'id'
                ? 'Select shared spreadsheet'
                : 'Sign in with Google',
          )}
        </button>
        {busy && <p role="status">{t('Working…')}</p>}
        {error && <p role="alert">{t(error)}</p>}
        {token && (
          <button disabled={busy} onClick={() => lock('')}>
            {t('End Google session')}
          </button>
        )}
      </div>
    );

  const current = data;
  const linked = data.link;
  function refresh(target?: Tool, button?: EventTarget) {
    const id = generation.current;
    run(async () => {
      const [, remote] = await Promise.all([
        verify(token, linked),
        sheet.read(button),
      ]);
      if (id !== generation.current) return;
      const fresh =
        remote === linked.version ? current : await openTeam(token, linked);
      if (id !== generation.current) return;
      sheet.checked();
      set(fresh);
      if (target) {
        const latest = fresh.tools.find((x) => x.tag === target.tag);
        scanning(false);
        if (!latest || changedTool(current, fresh, target.tag)) {
          filterBy(undefined);
          find(target.tag);
          notify(
            'This item changed. Review its latest status before continuing.',
          );
          return;
        }
        choose(latest);
      }
    }, 'Could not refresh. Check your connection and try again.');
  }
  async function commit(next: State, photos: Photos = new Map()) {
    const id = generation.current;
    await verify(token, linked);
    if (id !== generation.current) return;
    const rows = evolve(current, next);
    const pending = {...current, ...project(rows)};
    const uploaded = new Map<string, string>();
    let candidate: State = pending;
    let saved;
    // Keep the original baseline. Only replay on tags no other writer touched.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        saved = await publish(token, candidate, photos, uploaded);
        break;
      } catch (e) {
        if (!(e instanceof Error) || e.message !== 'Conflict') throw e;
        await verify(token, linked);
        const remote = await pull(token, linked.id, undefined, linked.folder);
        if (id !== generation.current) return;
        const edits = rows.slice(linked.count);
        if (
          edits.length &&
          edits.every((edit) => remote.data.rows.some((v) => v.id === edit.id))
        ) {
          saved = remote.link;
          break;
        }
        const result = reconcile(pending, remote);
        if (result.conflicts || attempt === 2) {
          set({...current, ...remote.data, link: remote.link});
          close();
          notify(
            'Not saved. Another employee updated the register. Check the current holder.',
          );
          return;
        }
        candidate = result.merged;
      }
    }
    if (!saved) throw Error('Conflict');
    if (id !== generation.current) return;
    // Refresh from the sheet so new images use Drive IDs and no JPEGs remain in state.
    let updated;
    try {
      updated = await openTeam(token, saved);
    } catch {
      if (id === generation.current)
        lock('Handoff saved. Sign in again to refresh the register.');
      return;
    }
    if (id === generation.current) {
      set(updated);
      close();
      notify('Handoff saved');
    }
  }
  const open = openLoans(data);
  const tools = data.tools.filter(
    (x) =>
      x.asset?.quantity === undefined &&
      x.reason !== 'Retired' &&
      (!filter ||
        (filter === 'Return'
          ? open.has(x.tag)
          : !open.has(x.tag) && !x.hold)) &&
      [x.tag, x.model, x.serial, x.site, open.get(x.tag)?.worker]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <TeamMode.Provider value={true}>
      <div className="equipment">
        <div className="eq-heading">
          <div>
            <small>{t('Employee access')}</small>
            <h1>{t('Equipment checkout')}</h1>
          </div>
          <div className="eq-buttons">
            <button onClick={() => lock('')}>{t('End Google session')}</button>
          </div>
        </div>
        <div className="team-actions">
          {(['Check out', 'Return'] as const).map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => filterBy(filter === f ? undefined : f)}
            >
              {t(f)} ·{' '}
              {f === 'Return'
                ? open.size
                : data.tools.filter(
                    (x) =>
                      x.asset?.quantity === undefined &&
                      !x.hold &&
                      !open.has(x.tag),
                  ).length}
            </button>
          ))}
          <button
            disabled={busy}
            aria-label={t('Scan QR')}
            onClick={() => scanning(true)}
          >
            <Icon name="focus" />
          </button>
        </div>
        <SyncStatus
          link={linked}
          time={sheet.time}
          busy={busy}
          error={error}
          refresh={() => refresh()}
        />
        {notice && <p role="status">{t(notice)}</p>}
        <label className="eq-search">
          <Icon name="search" />
          <input
            type="search"
            aria-label={t('Search equipment')}
            placeholder={t('Tag, name, serial or borrower')}
            value={query}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <div className="eq-list">
          {!tools.length && <p>{t('No matching items.')}</p>}
          {tools.map((x) => {
            const loan = open.get(x.tag);
            return (
              <div key={x.tag} className="eq-row team-tool">
                <div className="eq-name">
                  <b>
                    #{x.tag} · {x.model}
                  </b>
                  <small>
                    {[x.serial, x.site].filter(Boolean).join(' · ')}
                  </small>
                </div>
                <div className="eq-status">
                  <b>
                    {loan && x.reason && t(x.reason) + ' · '}
                    {loan
                      ? loan.worker
                      : t(x.reason || (x.hold ? 'On hold' : 'Available'))}
                  </b>
                  {loan?.out.expected && (
                    <small
                      className={loan.out.expected < localDay() ? 'danger' : ''}
                    >
                      {t(
                        loan.out.expected < localDay()
                          ? 'Overdue'
                          : 'Expected return',
                      )}{' '}
                      · {loan.out.expected}
                    </small>
                  )}
                </div>
                <button
                  className={loan ? 'eq-return' : 'eq-issue'}
                  disabled={busy || (x.hold && !loan)}
                  onPointerDown={sheet.prepare}
                  onClick={(e) => refresh(x, e.currentTarget)}
                >
                  {t(loan ? 'Return' : x.hold ? 'On hold' : 'Check out')}
                </button>
              </div>
            );
          })}
        </div>
        {(tool || scan) && (
          <dialog
            ref={dialog}
            onCancel={(e) => (busy ? e.preventDefault() : close())}
            aria-label={t('Equipment checkout')}
          >
            <section>
              <div className="row">
                <h2>
                  {tool ? '#' + tool.tag + ' · ' + tool.model : t('Scan QR')}
                </h2>
                <button disabled={busy} aria-label={t('Close')} onClick={close}>
                  <Icon name="close" />
                </button>
              </div>
              <fieldset disabled={busy}>
                {tool ? (
                  <Inspect {...{tool, data, commit, run, token}} />
                ) : (
                  <Scanner
                    data={data}
                    select={(tag) => {
                      const x = data.tools.find(
                        (y) =>
                          y.tag.toUpperCase() === tag.toUpperCase() &&
                          y.asset?.quantity === undefined &&
                          (!y.hold || open.has(y.tag)),
                      );
                      if (!x) return false;
                      refresh(x);
                      return true;
                    }}
                  />
                )}
              </fieldset>
              {busy && <p role="status">{t('Working…')}</p>}
              {error && <p role="alert">{t(error)}</p>}
            </section>
          </dialog>
        )}
      </div>
    </TeamMode.Provider>
  );
}
