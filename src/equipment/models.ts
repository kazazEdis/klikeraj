import {openLoans, type Register, type Tool} from './register';

export function cleanModel(name: string) {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

// Use only conservative equivalence for storage and reporting. Punctuation,
// accents and digits can distinguish products and are never silently removed.
export function modelKey(name: string) {
  return cleanModel(name).toLowerCase();
}

function searchKey(name: string) {
  return modelKey(name)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

// Bounded edit distance including adjacent transpositions.
function distance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let previous = Array.from({length: b.length + 1}, (_, i) => i);
  let older = previous;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(
        row[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        cost = Math.min(cost, older[j - 2] + 1);
      row.push(cost);
      best = Math.min(best, cost);
    }
    if (best > limit) return Infinity;
    older = previous;
    previous = row;
  }
  return previous[b.length];
}

export class ModelCatalog {
  private entries = new Map<string, {name: string; search: string}>();
  constructor(items: Pick<Tool, 'model'>[]) {
    for (const item of items) this.add(item.model);
  }
  add(name: string) {
    const key = modelKey(name);
    if (key && !this.entries.has(key))
      this.entries.set(key, {name: cleanModel(name), search: searchKey(name)});
  }
  lookup(name: string) {
    return this.entries.get(modelKey(name))?.name;
  }
  names() {
    return Array.from(this.entries.values(), (entry) => entry.name).sort();
  }
  similar(value: string) {
    const query = searchKey(value);
    if (!query) return [];
    const limit = Math.min(3, Math.floor((query.length + 1) / 4));
    const matches: {name: string; score: number}[] = [];
    for (const {name, search} of this.entries.values()) {
      if (Math.abs(query.length - search.length) > limit) continue;
      const score = distance(query, search, limit);
      if (score <= limit) matches.push({name, score});
    }
    return matches
      .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
      .slice(0, 4)
      .map((x) => x.name);
  }
}

export function reviewModels(existing: Tool[], rows: Pick<Tool, 'model'>[]) {
  const catalog = new ModelCatalog(existing);
  const added = new Map<string, string[]>();
  const names = rows.map(({model}) => {
    const found = catalog.lookup(model);
    if (found) return found;
    const name = cleanModel(model);
    if (name && name.length <= 100) {
      added.set(name, catalog.similar(name));
      catalog.add(name);
    }
    return name;
  });
  return {names, added};
}

export function modelSummary(data: Register) {
  const loans = openLoans(data);
  const groups = new Map<
    string,
    {
      model: string;
      total: number;
      out: number;
      held: number;
      variants: Set<string>;
    }
  >();
  for (const item of data.tools) {
    const key = modelKey(item.model);
    const group = groups.get(key) ?? {
      model: cleanModel(item.model),
      total: 0,
      out: 0,
      held: 0,
      variants: new Set<string>(),
    };
    group.total++;
    group.variants.add(item.model);
    if (loans.has(item.tag)) group.out++;
    else if (item.hold) group.held++;
    groups.set(key, group);
  }
  return [
    [
      'Model key',
      'Model',
      'Items',
      'Available',
      'Checked out',
      'On hold',
      'Spelling variants',
    ],
    ...Array.from(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, g]) => [
        key,
        g.model,
        g.total,
        g.total - g.out - g.held,
        g.out,
        g.held,
        g.variants.size,
      ]),
  ];
}
