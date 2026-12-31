import {useLocale} from '../locale';
import type {Tool, Asset} from './register';
import {Photo} from './Media';
import {uid} from '../model';
import {modelKey} from './models';

const groups: [string, [keyof Asset, string, string?][]][] = [
  [
    'Classification',
    [
      ['manufacturer', 'Manufacturer'],
      ['subcategory', 'Subcategory'],
      ['kit', 'Kit'],
      ['accessories', 'Included accessories'],
    ],
  ],
  [
    'Purchase & warranty',
    [
      ['supplier', 'Supplier'],
      ['price', 'Purchase price (€)', 'number'],
      ['purchased', 'Purchase date', 'date'],
      ['life', 'Useful life (years)', 'number'],
      ['warranty', 'Warranty ends', 'date'],
    ],
  ],
  [
    'Reservation',
    [
      ['reserved', 'Reserved for'],
      ['start', 'From', 'date'],
      ['end', 'Until', 'date'],
    ],
  ],
  [
    'Consumable stock',
    [
      ['quantity', 'Quantity on hand', 'number'],
      ['minimum', 'Low stock threshold', 'number'],
    ],
  ],
];
export function assetValues(
  text: (key: string) => string,
  tools: Tool[],
  model: string,
  prior?: Tool,
) {
  const asset: Asset = {};
  for (const [, fields] of groups)
    for (const [key] of fields) if (text(key)) asset[key] = text(key);
  if (text('serviceNote')) asset.serviceNote = text('serviceNote');
  for (const [field, id] of [
    ['category', 'categoryId'],
    ['site', 'locationId'],
    ['model', 'modelId'],
  ] as const) {
    const name = field === 'model' ? model : text(field);
    if (!name) continue;
    const match = tools.find(
      (x) => x.asset?.[id] && modelKey(x[field] ?? '') === modelKey(name),
    );
    asset[id] =
      match?.asset?.[id] ??
      (field === 'model' || prior?.[field] === name
        ? prior?.asset?.[id]
        : undefined) ??
      uid();
  }
  return asset;
}
export function AssetFields({
  tools,
  tool,
  photo,
  setPhoto,
  out,
}: {
  tools: Tool[];
  tool?: Tool;
  photo: File | undefined;
  setPhoto: (file?: File) => void;
  out: boolean;
}) {
  const {t} = useLocale();
  function options(key: keyof Asset | 'category') {
    const values = new Set(
      tools
        .map((x) => (key === 'category' ? x.category : x.asset?.[key]))
        .filter(Boolean),
    );
    return (
      <datalist id={'asset-' + key}>
        {Array.from(values).map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    );
  }
  return (
    <>
      <label>
        {t('Category')}
        <input
          name="category"
          maxLength={100}
          defaultValue={tool?.category}
          list="asset-category"
        />
      </label>
      {options('category')}
      <details>
        <summary>
          {t('Registration photo')}
          {photo ? ' ✓' : ''}
        </summary>
        {tool?.cover && (
          <Photo id={tool.cover} label={t('Registration photo')} />
        )}
        <div className="photo-actions">
          {[true, false].map((camera) => (
            <label key={String(camera)}>
              {t(camera ? 'Take photo' : 'Upload photo')}
              <input
                type="file"
                accept="image/*"
                capture={camera ? 'environment' : undefined}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setPhoto(f);
                  e.target.value = '';
                }}
              />
            </label>
          ))}
        </div>
        {photo && (
          <button type="button" onClick={() => setPhoto()}>
            × {photo.name}
          </button>
        )}
      </details>
      {groups.map(([group, fields]) =>
        group === 'Consumable stock' && out ? null : (
          <details
            key={group}
            open={
              (group === 'Consumable stock' && !!tool?.asset?.quantity) ||
              (group === 'Reservation' && !!tool?.asset?.reserved)
            }
          >
            <summary>{t(group)}</summary>
            {group === 'Consumable stock' && (
              <small>
                {t(
                  'Enter a quantity for supplies. Leave blank for items that must be returned.',
                )}
              </small>
            )}
            {group === 'Reservation' && (
              <small>
                {t(
                  'One planned loan per item. Clear all three fields to cancel.',
                )}
              </small>
            )}
            {fields.map(([key, label, type]) => (
              <label key={key}>
                {t(label)}
                <input
                  name={key}
                  type={type ?? 'text'}
                  list={!type ? 'asset-' + key : undefined}
                  min={type === 'number' ? (key === 'life' ? 1 : 0) : undefined}
                  max={
                    type === 'number'
                      ? key === 'life'
                        ? 99
                        : 999999999
                      : undefined
                  }
                  step={key === 'price' ? 0.01 : undefined}
                  maxLength={key === 'accessories' ? 500 : 100}
                  defaultValue={tool?.asset?.[key]}
                />
                {!type && options(key)}
              </label>
            ))}
          </details>
        ),
      )}
    </>
  );
}
