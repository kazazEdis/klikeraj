import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {render} from './memory.mjs';

test('indexes nested notes deterministically and rejects broken references', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'klik-memory-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'MEMORY/sub'), {recursive: true});
  const note = join(dir, 'MEMORY/sub/z.md');
  writeFileSync(note, '# Last\r\n\r\nSummary\r\n\r\n[A](../a.md)');
  assert.throws(() => render(dir), /Broken project link/);
  writeFileSync(join(dir, 'MEMORY/a.md'), '# First\n\nSummary');
  assert.match(render(dir), /First.*\n.*Last.*MEMORY\/sub\/z.md/);
  writeFileSync(note, '# First\n\nSummary');
  assert.throws(() => render(dir), /unique heading/);
});
