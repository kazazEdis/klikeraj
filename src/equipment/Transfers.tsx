import {Recovery, Merge} from './Recovery';
import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {csv, download} from '../model';
import {parseTools, rowsFor, validateRegister, type Tool} from './register';
import {backup, unpack} from './storage';
import {checkVersion, loadGoogle, publish, pull, signIn} from './google';
import type {Actions} from './Transactions';

export function Files({data, run, commit}: Actions) {
  const {t} = useLocale();
  const [preview, set] = useState<Tool[]>([]);
  const rows = rowsFor(data, (key) =>
    data.link?.files[key]
      ? 'https://drive.google.com/file/d/' + data.link.files[key] + '/view'
      : key + '.jpg',
  );
  return (
    <>
      <h3>{t('Import tools')}</h3>
      <small>{t('CSV columns in order')} — Tag, Model, Serial</small>
      <label>
        {t('Choose CSV')}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            set([]);
            if (file)
              run(async () => {
                const tools = parseTools(await file.text());
                validateRegister({...data, tools: [...data.tools, ...tools]});
                set(tools);
              }, 'Check the CSV headers and use unique tags.');
          }}
        />
      </label>
      {!!preview.length && (
        <>
          <div className="import-list">
            {preview.map((x) => (
              <p key={x.tag}>
                #{x.tag} · {x.model} · {x.serial}
              </p>
            ))}
          </div>
          <button
            className="primary"
            onClick={() =>
              run(() =>
                commit({
                  ...data,
                  dirty: true,
                  tools: [...data.tools, ...preview],
                }),
              )
            }
          >
            {t('Import tools')} ({preview.length})
          </button>
        </>
      )}
      <h3>{t('Export')}</h3>
      <Recovery {...{data, run, commit}} />
      <div className="options">
        <button onClick={() => download('tools.csv', csv(rows[0]), 'text/csv')}>
          {t('Tool status')} · CSV
        </button>
        <button
          onClick={() => download('handoffs.csv', csv(rows[1]), 'text/csv')}
        >
          {t('Handoff history')} · CSV
        </button>
        <button onClick={() => run(() => backup(data))}>
          {t('Back up register with photos')}
        </button>
        <label>
          {t('Restore equipment backup')}
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                run(async () => {
                  const {data: restored, photos} = unpack(
                    JSON.parse(await file.text()),
                  );
                  if (data.tools.length) {
                    if (
                      !confirm(
                        t(
                          'Replace this register? A backup will download first.',
                        ),
                      )
                    )
                      return;
                    await backup(data);
                  }
                  await commit(
                    {...restored, revision: data.revision, dirty: true},
                    photos,
                  );
                }, 'Cannot restore this equipment backup.');
            }}
          />
        </label>
      </div>
    </>
  );
}
const client: string = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
const configured = /^\d+[\w-]*\.apps\.googleusercontent\.com$/.test(client);
export function Sheets({
  data,
  run,
  commit,
  token,
  setToken,
}: Actions & {token: string; setToken: (token: string) => void}) {
  const {t, lang} = useLocale();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  useEffect(() => {
    if (!configured || token || status !== 'loading') return;
    let active = true;
    loadGoogle().then(
      () => {
        if (active) setStatus('ready');
      },
      () => {
        if (active) setStatus('failed');
      },
    );
    return () => {
      active = false;
    };
  }, [token, status]);
  const url = data.link
    ? 'https://docs.google.com/spreadsheets/d/' + data.link.id + '/edit'
    : '';
  const [source, setSource] = useState(url);
  return (
    <>
      <p>
        {t(
          'Linked registers sync automatically while signed in. Names go to Sheets and photos to a private Drive folder.',
        )}
      </p>
      {data.link && (
        <>
          <a href={url} target="_blank" rel="noreferrer">
            {t('Open spreadsheet')} ↗
          </a>
          <a
            target="_blank"
            rel="noreferrer"
            href={'https://drive.google.com/drive/folders/' + data.link.folder}
          >
            {t('Photo folder')} ↗
          </a>
          <small>
            {t('Last transfer')} ·{' '}
            {new Date(data.link.synced).toLocaleString(lang)}
          </small>
        </>
      )}
      {!token ? (
        <>
          {!configured ? (
            <p role="status">
              {t(
                'Google sync is unavailable on this site. You can still save locally and export a backup.',
              )}
            </p>
          ) : status === 'failed' ? (
            <button onClick={() => setStatus('loading')}>
              {t('Retry Google sign-in')}
            </button>
          ) : status === 'loading' ? (
            <p role="status">{t('Loading…')}</p>
          ) : (
            <button
              className="primary"
              onClick={() =>
                run(async () => {
                  setToken(await signIn(client, !!data.link));
                }, 'Sign-in failed or cancelled. Allow pop-ups and try again.')
              }
            >
              {t('Sign in with Google')}
            </button>
          )}
        </>
      ) : (
        <>
          <button
            className="primary"
            disabled={!data.tools.length}
            onClick={() =>
              run(async () => {
                if (
                  data.link &&
                  !confirm(t('Update the linked inventory table?'))
                )
                  return;
                const link = await publish(token, data);
                await commit({...data, link, dirty: false});
              }, 'Google transfer failed. Check access and sign in again.')
            }
          >
            {t(
              data.link ? 'Update linked sheet' : 'Create private spreadsheet',
            )}
          </button>
          <Merge {...{data, run, commit, token}} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                if (
                  data.tools.length &&
                  !confirm(
                    t('Replace this register? A backup will download first.'),
                  )
                )
                  return;
                const result = await pull(token, source);
                if (data.tools.length) await backup(data);
                await commit(
                  {...data, ...result.data, link: result.link, dirty: false},
                  result.photos,
                );
              }, 'Unable to open this register. Use a Klikeraj spreadsheet from the same Google account.');
            }}
          >
            <label>
              {t('Klikeraj spreadsheet URL')}
              <input
                type="url"
                required
                placeholder="https://docs.google.com/spreadsheets/d/…"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </label>
            <button>{t('Load from Google Sheets')}</button>
          </form>
          {data.link && (
            <button
              onClick={() =>
                run(async () => {
                  if (
                    !confirm(
                      t(
                        'Copy all versions and photos to a new sheet and folder in the selected Google account? The original stays unchanged.',
                      ),
                    )
                  )
                    return;
                  const destination = await signIn(client);
                  if (!data.link) return;
                  await checkVersion(token, data.link);
                  const link = await publish(destination, {
                    ...data,
                    link: undefined,
                  });
                  await checkVersion(token, data.link);
                  await commit({...data, link, dirty: false});
                  setToken(destination);
                }, 'Migration failed. The original link is unchanged.')
              }
            >
              {t('Migrate to another Drive')}
            </button>
          )}
          <button onClick={() => setToken('')}>
            {t('End Google session')}
          </button>
        </>
      )}
      {data.link && (
        <button
          onClick={() =>
            run(() => commit({...data, link: undefined, dirty: true}))
          }
        >
          {t('Unlink on this device')}
        </button>
      )}
      <small>
        {t('Use one editor at a time. Sign in again after a reload.')}
      </small>
    </>
  );
}
