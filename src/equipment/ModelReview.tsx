import {useId, useMemo} from 'react';
import {useLocale} from '../locale';
import type {Tool} from './register';
import {ModelCatalog} from './models';

export function useModelOptions(items: Tool[]) {
  const id = useId();
  const names = useMemo(() => new ModelCatalog(items).names(), [items]);
  return {
    id,
    options: (
      <datalist id={id}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    ),
  };
}

export function ModelReview({
  added,
  replace,
}: {
  added: Map<string, string[]>;
  replace: (from: string, to: string) => void;
}) {
  const {t} = useLocale();
  if (!added.size) return null;
  return (
    <div className="model-review">
      <strong role="status">
        {t('New models')} · {added.size}
      </strong>
      <small>
        {t(
          'Check the spelling before saving. Items of the same model can share a name.',
        )}
      </small>
      {Array.from(
        added,
        ([name, matches]) =>
          matches.length > 0 && (
            <div key={JSON.stringify([name, matches])}>
              <strong>{name}</strong>
              <small>{t('Use an existing or earlier model instead?')}</small>
              <div className="model-options">
                {matches.map((match) => (
                  <button
                    type="button"
                    key={match}
                    onClick={() => replace(name, match)}
                  >
                    {match}
                  </button>
                ))}
              </div>
              <label>
                <input type="checkbox" required />
                {t('Keep as a separate model')}
              </label>
            </div>
          ),
      )}
    </div>
  );
}
