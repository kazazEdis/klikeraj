import {useLocale, LanguageSelect} from './locale';
import {useState} from 'react';
import type {Board} from './model';

// Only the board title, labels, values, colors and targets leave the browser.
export function shareLink(b: Board) {
  const payload = [
    b.name,
    b.items.map(({name, value, color, goal}) => [name, value, color, goal]),
  ];
  return (
    window.location.origin +
    '/#view=' +
    encodeURIComponent(JSON.stringify(payload))
  );
}
export default function Share() {
  const {t} = useLocale();
  const [snapshot] = useState(() => {
    try {
      const payload: unknown = JSON.parse(
        decodeURIComponent(window.location.hash.slice(6)),
      );
      if (!Array.isArray(payload)) return null;
      const [name, rows] = payload;
      if (typeof name !== 'string' || name.length > 60 || !Array.isArray(rows))
        return null;
      const items = rows.map((row: unknown) => {
        if (!Array.isArray(row)) throw Error();
        const [label, value, color, goal] = row;
        if (
          typeof label !== 'string' ||
          label.length > 60 ||
          !Number.isSafeInteger(value) ||
          !Number.isSafeInteger(color) ||
          !(goal === null || Number.isSafeInteger(goal))
        )
          throw Error();
        return {
          name: label,
          value: Number(value),
          goal: goal === null ? null : Number(goal),
        };
      });
      return {name, items};
    } catch {
      return null;
    }
  });
  return (
    <main className="wrap">
      <div className="heading">
        <a className="logo" href="/">
          <img src="/favicon.svg" width="36" alt="" />
          Klikeraj
        </a>
        <LanguageSelect />
        <p>{t('Read-only snapshot')}</p>
        <h1>{snapshot ? snapshot.name : t('Invalid snapshot link')}</h1>
      </div>
      {snapshot?.items.map((c, i) => (
        <p className="row" key={i}>
          <span>{c.name}</span>
          <strong>
            {c.value}
            {c.goal ? ' / ' + c.goal : ''}
          </strong>
        </p>
      ))}
      <a href="/">{t('Open my counters')}</a>
    </main>
  );
}
