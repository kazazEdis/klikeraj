import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {ModelCatalog, modelSummary, reviewModels} from './models';
import {empty} from './register';
import {ToolForm} from './Transactions';
import {draftItems} from './ItemList';

const tools = draftItems(
  [],
  ['Bosch GBH 240', 'BOSCH  GBH 240', 'Šator', 'Tripod'],
);
it('reuses registered spelling without merging punctuation, accents or digits', () => {
  const catalog = new ModelCatalog(tools);
  expect(catalog.names()).toEqual(['Bosch GBH 240', 'Tripod', 'Šator']);
  expect(catalog.lookup(' bosch  gbh 240 ')).toBe('Bosch GBH 240');
  for (const [model, match] of [
    ['Sator', 'Šator'],
    ['Bosch GBH-240', 'Bosch GBH 240'],
    ['Bosch GBH 260', 'Bosch GBH 240'],
    ['Trpiod', 'Tripod'],
  ]) {
    expect(catalog.lookup(model)).toBeUndefined();
    expect(catalog.similar(model)).toContain(match);
  }
  expect(catalog.similar('Laptop')).toEqual([]);
});
it('reviews new variants within a batch and preserves repeated items', () => {
  const result = reviewModels(
    tools,
    draftItems([], ['Camera', ' CAMERA ', 'Camrea', 'tripod']),
  );
  expect(result.names).toEqual(['Camera', 'Camera', 'Camrea', 'Tripod']);
  expect(result.added.get('Camrea')).toContain('Camera');
  expect(result.added.size).toBe(2);
});
it('groups current items and counts legacy variants without changing input', () => {
  const items = tools.map((item, i) => ({...item, hold: i === 1}));
  const report = modelSummary({
    tools: items,
    loans: [
      {
        tag: '01',
        worker: 'Ana',
        out: {time: '2026-03-01', condition: 'Good', note: '', photo: ''},
      },
    ],
  });
  expect(report).toContainEqual([
    'bosch gbh 240',
    'Bosch GBH 240',
    2,
    0,
    1,
    1,
    2,
  ]);
  expect(items[1].model).toBe('BOSCH  GBH 240');
});
it('requires a decision for a close match and saves a separate tagged item', () => {
  const commit = vi.fn();
  const {container} = render(
    <ToolForm
      data={{...empty, tools}}
      commit={commit}
      run={(action) => void action()}
    />,
  );
  const model = screen.getByLabelText('Name or model') as HTMLInputElement;
  expect(model.list?.options.length).toBe(3);
  fireEvent.change(model, {target: {value: 'Trpiod'}});
  expect(container.querySelector('form')?.checkValidity()).toBe(false);
  fireEvent.click(screen.getByText('Keep as a separate model'));
  expect(container.querySelector('form')?.checkValidity()).toBe(true);
  fireEvent.change(model, {target: {value: 'Tripod2'}});
  expect(container.querySelector('form')?.checkValidity()).toBe(false);
  fireEvent.click(screen.getByRole('button', {name: 'Tripod'}));
  fireEvent.click(screen.getByRole('button', {name: 'Add item'}));
  expect(commit.mock.calls[0][0].tools.at(-1)).toMatchObject({
    tag: '05',
    model: 'Tripod',
  });
});
