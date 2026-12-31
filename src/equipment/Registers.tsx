import {useState} from 'react';
import {useLocale} from '../locale';
import {
  demo,
  inventories,
  inventoryId,
  newInventory,
  switchInventory,
} from './inventories';

export function Registers() {
  const {t} = useLocale();
  const [error, fail] = useState(false);
  const choices = [
    {id: '', name: t('Main inventory')},
    ...inventories(),
    {id: 'demo', name: t('Sample inventory')},
  ];
  return (
    <>
      <small>
        {t(
          'Each inventory has separate items, people and backups. Switching ends the current Google session.',
        )}
      </small>
      {choices.map((x) => (
        <button
          type="button"
          key={x.id}
          disabled={x.id === inventoryId}
          onClick={() => {
            try {
              switchInventory(x.id);
            } catch {
              fail(true);
            }
          }}
        >
          {x.name} {x.id === inventoryId ? '✓' : ''}
        </button>
      ))}
      {demo && (
        <small>
          {t(
            'Practice locally. Sample changes clear when you leave this screen.',
          )}
        </small>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get('name')).trim();
          try {
            if (
              choices.some((x) => x.name.toLowerCase() === name.toLowerCase())
            )
              throw Error();
            newInventory(name);
          } catch {
            fail(true);
          }
        }}
      >
        <label>
          {t('Inventory name')}
          <input name="name" required maxLength={70} />
        </label>
        <button className="primary">{t('Create inventory')}</button>
        {error && (
          <small role="alert">
            {t('Choose a unique name and allow browser storage.')}
          </small>
        )}
      </form>
    </>
  );
}
