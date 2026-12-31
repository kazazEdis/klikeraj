import type {OwnerSession} from './useOwnerSession';
import {ModelReview} from './ModelReview';
import {reviewModels, modelKey, modelSummary} from './models';
import {selectResource, pickerEnabled} from './picker';
import {fileAt} from './access';
import {rotation, toggleRotation} from './safety';
import {Recovery, Merge} from './Recovery';
import {useEffect, useMemo, useState} from 'react';
import {useLocale} from '../locale';
import {TableExport} from '../TableExport';
import {parseTools, rowsFor, validateRegister, type Tool} from './register';
import {backup, unpack} from './storage';
import {
  client,
  configured,
  inspectWorkbook,
  sheetId,
  checkVersion,
  loadGoogle,
  publish,
  pull,
  signIn,
} from './google';
import type {Actions} from './Transactions';

export function Files({data, run, commit}: Actions) {
  const {t} = useLocale();
  const [preview, set] = useState<Tool[]>([]);
  const models = useMemo(
    () => reviewModels(data.tools, preview),
    [data.tools, preview],
  );
  const rows = rowsFor(data, (key) =>
    data.link?.files[key]
      ? 'https://drive.google.com/file/d/' + data.link.files[key] + '/view'
      : key + '.jpg',
  );
  return (
    <>
      <h3>{t('Import items')}</h3>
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
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const items = preview.map((item, i) => ({
              ...item,
              model: models.names[i],
            }));
            run(() =>
              commit({...data, dirty: true, tools: [...data.tools, ...items]}),
            );
          }}
        >
          <div className="import-list">
            {preview.map((x, i) => (
              <p key={x.tag}>
                #{x.tag} · {models.names[i]} · {x.serial}
              </p>
            ))}
          </div>
          <ModelReview
            added={models.added}
            replace={(from, to) =>
              set(
                preview.map((item) =>
                  modelKey(item.model) === modelKey(from)
                    ? {...item, model: to}
                    : item,
                ),
              )
            }
          />
          <button className="primary">
            {t('Import items')} ({preview.length})
          </button>
        </form>
      )}
      <h3>{t('Export')}</h3>
      <Recovery {...{data, run, commit}} />
      <div className="options">
        <TableExport file="tools.csv" title="Item status" rows={rows[0]} />
        <TableExport
          file="handoffs.csv"
          title="Handoff history"
          rows={rows[1]}
        />
        <TableExport
          file="models.csv"
          title="Model summary"
          rows={modelSummary(data)}
        />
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
                  if (data.link?.place) throw Error('Stop sharing');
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
export function Sheets({
  data,
  run,
  commit,
  token,
  setToken,
  hint,
  drive,
  suggested = '',
  moved,
}: Actions & {
  token: string;
  setToken: (token: string) => void;
  hint: OwnerSession['hint'];
  // The inventory can live in the user's Drive folder instead.
  drive: boolean;
  suggested?: string;
  // The sheet that another device uses instead by now.
  moved?: string;
}) {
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
  const target = data.link?.id || (fileAt(suggested) ? '' : suggested);
  const at = (id: string) =>
    id && 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
  const url = at(target);
  const [source, setSource] = useState(at(moved || target));
  async function pick(id = '') {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
    // A native modal makes the Google Picker iframe outside the dialog inert.
    dialog?.close();
    try {
      return await selectResource(token, id, false);
    } finally {
      if (dialog?.isConnected && !dialog.open) dialog.showModal();
    }
  }
  async function connect(browse = false) {
    const id = sheetId(browse ? await pick() : source);
    setSource(at(id));
    let destination;
    try {
      destination = await inspectWorkbook(token, id);
    } catch (e) {
      if (
        !(e instanceof Error) ||
        !['403', '404'].includes(e.message) ||
        !pickerEnabled ||
        browse
      )
        throw e;
      await pick(id);
      destination = await inspectWorkbook(token, id);
    }
    if (destination) {
      if (
        !confirm(
          t(
            'Add a new Inventory tab with your local items? Existing tabs stay unchanged. Everyone with spreadsheet access can see your inventory.',
          ),
        )
      )
        return;
      const link = await publish(
        token,
        {...data, link: undefined},
        undefined,
        undefined,
        destination,
      );
      await commit({...data, link, dirty: false});
      return;
    }
    const result = await pull(token, id);
    if (data.tools.length) {
      if (!confirm(t('Replace this register? A backup will download first.')))
        return;
      await backup(data);
    }
    await commit(
      {...data, ...result.data, link: result.link, dirty: false},
      result.photos,
    );
  }
  const openFailure =
    'Could not open this spreadsheet. Check the owner account and select the file in Google Drive.';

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
                  const {resume, account} = hint();
                  setToken(
                    await signIn(client, !!data.link && resume, account),
                  );
                }, 'Sign-in failed or cancelled. Allow pop-ups and try again.')
              }
            >
              {t('Sign in with Google')}
            </button>
          )}
        </>
      ) : (
        <>
          {!data.link && (
            <small>
              {t(
                'Start empty or include the items saved here. Klikeraj creates the spreadsheet and photo folder for you.',
              )}
            </small>
          )}
          <button
            className="primary"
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
          {data.link && <Backups id={data.link.id} run={run} />}
          <form
            className="connect-sheet"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => connect(), openFailure);
            }}
          >
            <h3>
              {t(data.link ? 'Open a register' : 'Use an existing spreadsheet')}
            </h3>
            <small>
              {t(
                'Choose a file you own or paste its link. You can add an Inventory tab without changing other tabs.',
              )}
            </small>
            {pickerEnabled ? (
              <button
                type="button"
                onClick={() => run(() => connect(true), openFailure)}
              >
                {t('Choose from Google Drive')}
              </button>
            ) : (
              <small>
                {t(
                  'File selection is unavailable. Links only work for spreadsheets already authorized for Klikeraj.',
                )}
              </small>
            )}
            <label>
              {t('Spreadsheet link')}
              <input
                inputMode="url"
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
      {data.link && drive && token && (
        <>
          <button
            onClick={() =>
              run(async () => {
                if (
                  !confirm(
                    t(
                      'Keep this inventory in your Drive folder instead of the sheet? The sheet stays as it is, but it no longer updates. Changes that coworkers make there will not appear here.',
                    ),
                  )
                )
                  return;
                // Take the latest handoffs along.
                await checkVersion(token, data.link!);
                await commit({...data, link: undefined, dirty: true});
              }, 'The sheet has newer changes. Choose Refresh and try again.')
            }
          >
            {t('Move to my Google Drive')}
          </button>
          <small>
            {t('For an inventory that only you use, on any of your devices.')}
          </small>
        </>
      )}
      {data.link && !(drive && token) && (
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

export function Backups({id, run}: {id: string; run: Actions['run']}) {
  const {t} = useLocale();
  const [value, setValue] = useState<Awaited<ReturnType<typeof rotation>>>();
  useEffect(() => {
    rotation(id)
      .then(setValue)
      .catch(() => {});
  }, [id]);
  return (
    <details>
      <summary>{t('Daily Drive backups')}</summary>
      <p>
        {t(
          'Keep three rotating JSON backups in My Drive, including photos and signatures. Runs on this device once a day after sync while the register is open. Older copies are overwritten.',
        )}
      </p>
      <label>
        <input
          type="checkbox"
          disabled={!value}
          checked={value?.enabled ?? false}
          onChange={(e) => {
            const enabled = e.target.checked;
            run(async () => setValue(await toggleRotation(id, enabled)));
          }}
        />
        {t('Enable daily backups')}
      </label>
      {value?.day && (
        <small>
          {t('Last backup')} · {value.day}
        </small>
      )}
      {value?.ids.map((file, i) => (
        <a
          key={file}
          href={
            'https://drive.google.com/file/d/' +
            encodeURIComponent(file) +
            '/view'
          }
          target="_blank"
          rel="noreferrer"
        >
          {t('Backup')} {i + 1} ↗{' '}
        </a>
      ))}
    </details>
  );
}
