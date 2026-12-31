import {inspectEvidence} from './safety';
import {pickerEnabled} from './picker';
import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {inviteUrl, listAccess, invite, revoke, type AccessList} from './access';
import type {Link} from './register';

export function AccessPanel({
  link,
  token,
  run,
}: {
  link: Link;
  token: string;
  run: (fn: () => Promise<void>, failure: string) => void;
}) {
  const {t, lang} = useLocale();
  const [list, set] = useState<AccessList>();
  const [failed, fail] = useState(false);
  const [message, notify] = useState('');
  const [audit, report] =
    useState<Awaited<ReturnType<typeof inspectEvidence>>>();
  const [email, enter] = useState('');
  const url = inviteUrl(link, lang);
  useEffect(() => {
    let live = true;
    listAccess(token, link)
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [token, link]);
  const failure =
    'Check both files in Drive. Access may have changed only partially.';
  function update(operation: () => Promise<void>, success: string) {
    notify('');
    run(async () => {
      try {
        await operation();
        enter('');
        notify(success);
      } finally {
        set(undefined);
        try {
          set(await listAccess(token, link));
        } catch {
          fail(true);
        }
      }
    }, failure);
  }
  if (!list)
    return (
      <p role="status">
        {t(
          failed
            ? link.place
              ? 'Sign in as the owner of the shared file and the photo folder.'
              : 'Sign in as the owner of both the sheet and the photo folder.'
            : 'Loading…',
        )}
      </p>
    );
  return (
    <>
      <small>
        {t(
          'Employees need internet and may own their uploads. Revoking access cannot recall copies. Back up the photos you need.',
        )}
      </small>
      <p>
        {t(
          link.place
            ? 'Only share with trusted staff. Editors can change the whole shared file and the photo folder in Drive, including names, photos and signatures.'
            : 'Only share with trusted staff. Editors can change the entire spreadsheet and folder in Drive, including names, photos and signatures.',
        )}
      </p>
      {!link.place && (
        <small>
          {t(
            'Sharing includes every tab in this spreadsheet. Use a separate workbook for private data.',
          )}
        </small>
      )}
      <small>
        {t(
          'Granting access turns off editor sharing for both resources. Send the link privately after granting access.',
        )}
      </small>
      {!pickerEnabled && (
        <p role="alert">
          {t(
            'Google Picker is not configured. New employees may be unable to open this inventory.',
          )}
        </p>
      )}
      {list.broad ? (
        <p role="alert">
          {t(
            'Remove link, group or domain access in Drive before inviting employees.',
          )}
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              confirm(t('Grant editor access to both resources?') + ' ' + email)
            )
              update(
                () => invite(token, link, email),
                'Access granted. Send the employee link privately.',
              );
          }}
        >
          <label>
            {t('Employee Google email')}
            <input
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => enter(e.target.value)}
            />
          </label>
          <button className="primary">{t('Grant access')}</button>
        </form>
      )}
      {message && <b role="status">{t(message)}</b>}
      <details>
        <summary>{t('Photo ownership')}</summary>
        <small>
          {t(
            'Before removing an employee, sync and export a full backup with photos. Employees may own uploads and delete them later.',
          )}
        </small>
        <button
          onClick={() =>
            run(
              async () => report(await inspectEvidence(token, link)),
              'Could not verify files. Check Google Drive.',
            )
          }
        >
          {t('Check photos and signatures')}
        </button>
        {audit && (
          <p role="status">
            {t('Files checked')} · {audit.total}
            <br />
            {t('Owned by others')} · {audit.external}
            <br />
            {t('Missing or outside the folder')} · {audit.unavailable}
          </p>
        )}
      </details>
      <h3>
        {t('Direct access')} · {list.members.length}
      </h3>
      {list.members.map((member) => (
        <div key={member.email} className="access-member">
          <div>
            {member.email}
            <br />
            <small>
              {[
                member.id && t(link.place ? 'Shared file' : 'Spreadsheet'),
                member.folder && t('Photo folder'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          {!list.broad && member.editable && member.id && member.folder && (
            <a
              href={
                'mailto:' +
                encodeURIComponent(member.email) +
                '?subject=' +
                encodeURIComponent(t('Equipment checkout')) +
                '&body=' +
                encodeURIComponent(
                  t(
                    'Sign in with your invited Google account to check equipment out or return it.',
                  ) +
                    '\n' +
                    url,
                )
              }
            >
              {t('Email invitation')}
            </a>
          )}
          <button
            className="danger"
            onClick={() => {
              if (
                confirm(
                  t('Remove direct access for this account?') +
                    ' ' +
                    member.email,
                )
              )
                update(
                  () => revoke(token, link, member.email),
                  'Direct permissions removed. Check other grants in Drive.',
                );
            }}
          >
            {t('Revoke')}
          </button>
        </div>
      ))}
      {!list.broad && (
        <>
          <label>
            {t('Employee link')}
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
          <button
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(url);
                notify('Copied');
              }, 'Select the link and copy it manually.')
            }
          >
            {t('Copy link')}
          </button>
        </>
      )}
      <small>
        {t(
          'Revoking access cannot erase downloads, independently shared files or files owned by the employee.',
        )}
      </small>
    </>
  );
}
