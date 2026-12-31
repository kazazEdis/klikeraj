import {useNavigation} from './navigation';
import type {Named} from './model';
import {createContext, useContext, useLayoutEffect, useState} from 'react';

const storageKey = 'klikeraj-language';
type Language = 'en' | 'hr';
let croatian: Readonly<Record<string, string>> | undefined;
// Croatian text ships separately so it does not delay the first screen in English.
export async function loadLanguage(lang: Language) {
  if (lang === 'hr') croatian ??= (await import('./hr.json')).default;
}
interface LocaleValue extends ReturnType<typeof useNavigation> {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string) => string;
  name: (x: Named) => string;
}
export function firstLanguage(): Language {
  const query = new URLSearchParams(window.location.search).get('lang');
  if (query === 'hr' || query === 'en') {
    return query;
  }
  if (window.location.pathname.startsWith('/hr/')) {
    return 'hr';
  }
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'hr' || saved === 'en') {
      return saved;
    }
  } catch {
    // The browser may disallow local storage.
  }
  return /^hr\b/i.test(navigator.language) ? 'hr' : 'en';
}
export function translate(lang: Language, key: string) {
  return lang === 'hr' && croatian && Object.hasOwn(croatian, key)
    ? croatian[key]
    : key;
}
const Locale = createContext<LocaleValue>({
  equipment: false,
  loans: false,
  navigate: (path) => location.assign(path),
  ledger: '',
  openLedger: () => {},
  setLang: () => {},
  lang: 'en',
  t: (s) => s,
  name: (x) => x.name,
});
export const useLocale = () => useContext(Locale);
export function Languages({children}: {children: React.ReactNode}) {
  const {equipment, loans, navigate, ledger, openLedger} = useNavigation();
  const [lang, choose] = useState(firstLanguage);
  function setLang(next: Language) {
    if (next === 'en' || croatian) choose(next);
    else
      loadLanguage(next).then(
        () => choose(next),
        () => console.warn('Croatian text unavailable'),
      );
  }
  const t = (key: string) => translate(lang, key);
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    const canonical = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    const url = new URL(window.location.href);
    const legacy = equipment && url.pathname.endsWith('/inventory-tracker/');
    if (equipment && !legacy) url.searchParams.set('type', 'inventory');
    url.pathname =
      (lang === 'hr' ? '/hr/' : '/') +
      (legacy ? 'inventory-tracker/' : loans || equipment ? 'ledgers/' : '');
    if (url.hash === '#equipment') url.hash = '';
    if (canonical) canonical.href = 'https://klikeraj.com' + url.pathname;
    document.title = loans
      ? lang === 'hr'
        ? 'Evidencije predmeta i novca | Klikeraj'
        : 'Personal ledgers for items and money | Klikeraj'
      : equipment
        ? lang === 'hr'
          ? 'Evidencija posudbi i povrata predmeta | Klikeraj'
          : 'Free Inventory and Item Lending Tracker | Klikeraj'
        : lang === 'hr'
          ? 'Klikeraj – Besplatni online brojač i evidencija posudbi'
          : 'Klikeraj – Free Online Tally Counter and Item Lending Tracker';
    url.searchParams.delete('lang');
    window.history.replaceState(window.history.state, '', url);
    try {
      localStorage.setItem(storageKey, lang);
    } catch {
      // The browser may disallow local storage.
    }
  }, [lang, equipment, loans]);
  const name = (x: Named) => (x.defaultName ? t(x.name) : x.name);
  return (
    <Locale.Provider
      value={{
        lang,
        setLang,
        t,
        name,
        equipment,
        loans,
        navigate,
        ledger,
        openLedger,
      }}
    >
      {children}
    </Locale.Provider>
  );
}
export function LanguageSelect({full = false}) {
  const {lang, setLang, t} = useLocale();
  return (
    <select
      className={full ? '' : 'locale'}
      aria-label={t('Language')}
      value={lang}
      onChange={(e) => setLang(e.target.value === 'hr' ? 'hr' : 'en')}
    >
      <option value="en" lang="en">
        {full ? 'English' : 'EN'}
      </option>
      <option value="hr" lang="hr">
        {full ? 'Hrvatski' : 'HR'}
      </option>
    </select>
  );
}
