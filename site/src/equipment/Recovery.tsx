import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {snapshots, recovery, backup} from './storage';
import {reconcile} from './reconcile';
import {storeOf} from './shared';
import type {Actions} from './Transactions';

export function Recovery({data, run, commit}: Actions) {
  const {t, lang} = useLocale();
  const [versions, set] = useState<Awaited<ReturnType<typeof snapshots>>>([]);
  useEffect(() => {
    snapshots()
      .then(set)
      .catch(() => {});
  }, []);
  return (
    <details>
      <summary>
        {t('Local recovery points')} ({versions.length})
      </summary>
      <small>
        {t(
          'The last ten register changes are kept on this device. Restoring disconnects Google sync.',
        )}
      </small>
      {versions.map((v, i) => (
        <div className="row" key={i}>
          <small>
            {new Date(v.time).toLocaleString(lang)} · {v.rows.length}
          </small>
          <button
            onClick={() =>
              run(async () => {
                if (data.link?.place) throw Error('Stop sharing');
                if (
                  !confirm(
                    t('Replace this register? A backup will download first.'),
                  )
                )
                  return;
                const view = await recovery(i);
                await backup(data);
                await commit({...view, revision: data.revision, dirty: true});
              })
            }
          >
            {t('Restore')}
          </button>
        </div>
      ))}
    </details>
  );
}
export function Merge({data, run, commit, token}: Actions & {token: string}) {
  const {t} = useLocale();
  const [reason, set] = useState('');
  if (!data.link || !data.dirty) return null;
  return (
    <>
      <button
        onClick={() =>
          run(async () => {
            if (!data.link) return;
            const remote = await storeOf(data.link).pull(token, data.link.id);
            if (remote.link.version === data.link.version) {
              set('No remote changes');
              return;
            }
            const result = reconcile(data, remote);
            if (result.conflicts) {
              set(
                t('Conflicting tags') +
                  ' · ' +
                  result.conflicts.join(', ') +
                  '. ' +
                  t(
                    'Back up both copies and verify custody before loading the sheet.',
                  ),
              );
              return;
            }
            if (!confirm(t('Combine changes to different items and sync?')))
              return;
            await backup(data);
            await commit(result.merged, remote.photos);
          })
        }
      >
        {t('Merge independent changes')}
      </button>
      {reason && <p role="status">{t(reason)}</p>}
    </>
  );
}
