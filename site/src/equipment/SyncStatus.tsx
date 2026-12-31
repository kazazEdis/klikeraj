import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {storeOf} from './shared';
import type {State, Link} from './register';

// A press can become a scroll. Only read the version until the click is confirmed.
export function useSheetCheck(token: string, link?: Link) {
  const [check, setCheck] = useState<{id: string; time: string}>();
  const probe = useRef<{
    link: Link;
    token: string;
    button: EventTarget;
    at: number;
    request: Promise<string>;
  }>();
  useEffect(() => {
    probe.current = undefined;
  }, [token, link]);
  function prepare(e: PointerEvent<HTMLButtonElement>) {
    if (!link || !token || !navigator.onLine || !e.isPrimary || e.button !== 0)
      return;
    const request = storeOf(link).version(token, link.id);
    // A cancelled gesture has no consumer. A click still receives the original rejection.
    void request.catch(() => {});
    probe.current = {
      link,
      token,
      button: e.currentTarget,
      at: performance.now(),
      request,
    };
  }
  function read(button?: EventTarget) {
    if (!link || !token) throw Error('Disconnected');
    const pending = probe.current;
    probe.current = undefined;
    if (
      pending &&
      pending.link === link &&
      pending.token === token &&
      pending.button === button &&
      performance.now() - pending.at < 1200
    )
      return pending.request;
    return storeOf(link).version(token, link.id);
  }
  function checked() {
    if (link) setCheck({id: link.id, time: new Date().toISOString()});
  }
  const time =
    link && check?.id === link.id && check.time > link.synced
      ? check.time
      : link?.synced;
  return {prepare, read, checked, time};
}

export function changedTool(before: State, after: State, tag: string) {
  const head = (state: State) =>
    state.rows?.find((x) => x.tag === tag && !x.until)?.id;
  return before.link?.id !== after.link?.id || head(before) !== head(after);
}

export function SyncStatus({
  link,
  time,
  refresh,
  online = true,
  signedIn = true,
  busy = false,
  error = '',
  pending = 0,
  images = 0,
  owner = false,
}: {
  link: Link;
  time?: string;
  refresh: () => void;
  online?: boolean;
  signedIn?: boolean;
  busy?: boolean;
  error?: string;
  pending?: number;
  images?: number;
  owner?: boolean;
}) {
  const {t, lang} = useLocale();
  const status = !online
    ? 'Offline'
    : !signedIn
      ? 'Log in to resume sync'
      : busy
        ? 'Syncing…'
        : error
          ? 'Sync paused'
          : pending
            ? link.place
              ? 'Update pending'
              : 'Sheet update pending'
            : 'Connected';
  return (
    <div className="sheet-status" data-ready={status === 'Connected'}>
      <div className="sheet-detail">
        <strong>
          <span aria-hidden="true" />
          {link.place ? (
            t('Google Drive')
          ) : owner ? (
            <a
              target="_blank"
              rel="noreferrer"
              aria-label={t('Open spreadsheet')}
              href={
                'https://docs.google.com/spreadsheets/d/' + link.id + '/edit'
              }
            >
              {t('Google Sheets')} ↗
            </a>
          ) : (
            t('Google Sheets')
          )}{' '}
          · <span role="status">{t(status)}</span>
        </strong>
        <small>
          {time && (
            <>
              {t('Last checked')}{' '}
              <time dateTime={time}>
                {new Date(time).toLocaleString(lang, {
                  dateStyle: 'short',
                  timeStyle: 'medium',
                })}
              </time>
            </>
          )}
          {!!pending && ' · ' + t('Pending changes') + ' ' + pending}
          {!!images && ' · ' + t('Pending images') + ' ' + images}
        </small>
        {error && online && (
          <small role="alert" className="danger">
            {t(error)}
          </small>
        )}
      </div>
      <button
        type="button"
        disabled={busy || !online}
        onClick={refresh}
        aria-busy={busy}
      >
        <Icon name={signedIn ? 'reset' : 'sheet'} size={17} />
        {t(signedIn ? 'Refresh' : 'Log in')}
      </button>
    </div>
  );
}
