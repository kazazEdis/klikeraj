import {useLocale} from '../locale';
import type {KnownInventory} from '../sync/inventories';
import {conflicts, decide, fresh, type Shared} from './branches';
import {project, type Version} from './history';
import {fileAt} from './access';
import type {State} from './register';
import '../sync/account.css';

// The place that another device chose since, if any. '' is the owner's Drive.
export function movedTo(link: string, known?: KnownInventory) {
  // The sync may not have recorded a change made in this browser yet.
  if (!known?.placed || known.sheet === link || known.link !== link) return;
  return known.sheet;
}
// Tells this browser when another device keeps the inventory elsewhere.
export function Placement({
  link,
  known,
  open,
}: {
  link: string;
  known?: KnownInventory;
  open: () => void;
}) {
  const {t} = useLocale();
  const place = movedTo(link, known);
  if (place === undefined) return null;
  return (
    <div role="status" className="drive-status">
      <span>
        {t(
          fileAt(place)
            ? 'On another device you share this inventory through a file in Google Drive. Open it here to see the same items.'
            : place
              ? 'On another device you keep this inventory in a Google Sheet. Load the sheet here to see the same items.'
              : fileAt(link)
                ? 'On another device you stopped sharing this inventory. Stop sharing it here too, or this browser will keep using the shared file.'
                : 'On another device you moved this inventory to your Google Drive. Move it here too, or this browser will keep using the old sheet.',
        )}
      </span>
      <div className="loan-actions">
        <button onClick={open}>
          {t(fileAt(place) || fileAt(link) ? 'Google Drive' : 'Google Sheets')}
        </button>
      </div>
    </div>
  );
}

// Asks once about each item that was changed on two devices.
export function ItemClashes({
  data,
  busy,
  choose,
}: {
  data: State;
  busy: boolean;
  choose: (next: State, shared: Shared) => void;
}) {
  const {t, lang} = useLocale();
  const copy = {rows: data.rows ?? [], shared: data.shared ?? fresh};
  const events = {
    Issue: 'Checked out',
    Return: 'Returned',
    Edit: 'Edit item',
    Register: 'Add item',
  };
  const line = (row: Version) =>
    [
      row.model,
      t(events[row.event]),
      row.person,
      row.condition && t(row.condition),
      row.note,
      new Date(row.from).toLocaleString(lang, {
        dateStyle: 'short',
        timeStyle: 'short',
      }),
    ]
      .filter(Boolean)
      .join(' · ');
  function settle(last: string) {
    const next = decide(copy, last);
    choose({...data, ...project(next.rows), dirty: true}, next.shared);
  }
  return conflicts(copy).map(({current, other}) => (
    <div key={other.id} role="status" className="drive-status">
      <b>
        #{current.tag} · {t('This item was changed on two devices.')}
      </b>
      <span>
        {t('Shown now')}: {line(current)}
      </span>
      <span>
        {t('Other version')}: {line(other)}
      </span>
      <div className="loan-actions">
        <button disabled={busy} onClick={() => settle(other.id)}>
          {t('Keep this one')}
        </button>
        <button disabled={busy} onClick={() => settle(current.id)}>
          {t('Use the other')}
        </button>
      </div>
    </div>
  ));
}
