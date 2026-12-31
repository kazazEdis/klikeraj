import {afterEach, expect, it, vi} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {spreadsheetText, TableExport} from './TableExport';

const rows = [
  ['Item', 'Count'],
  ['Šator', 2],
];
afterEach(() => vi.unstubAllGlobals());

it('keeps headers, numeric values and blank cells aligned in plain TSV', () => {
  expect(
    spreadsheetText([
      ...rows,
      ['Tripod, large', -3],
      ['a\tb\r\nc', null],
      [undefined, 0],
    ]),
  ).toBe('Item\tCount\r\nŠator\t2\r\nTripod, large\t-3\r\na b c\t\r\n\t0');
});

it('guards formula-like text and numeric identifiers', () => {
  expect(
    spreadsheetText([
      ['=1+2', '  @text', '+2', '-3', '0012', '1234567890123456'],
    ]),
  ).toBe("'=1+2\t'  @text\t'+2\t'-3\t'0012\t'1234567890123456");
});

it('only announces success after clipboard access succeeds', async () => {
  let done!: () => void;
  const writeText = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        done = resolve;
      }),
  );
  vi.stubGlobal('navigator', {clipboard: {writeText}});
  render(<TableExport file="test.csv" rows={rows} />);
  fireEvent.click(screen.getByText('Copy to Spreadsheet'));
  expect(writeText).toHaveBeenCalledWith('Item\tCount\r\nŠator\t2');
  expect(screen.queryByRole('status')).toBeNull();
  done();
  expect((await screen.findByRole('status')).textContent).toContain('Ctrl+V');
});

it('offers a selected manual copy when clipboard access fails', async () => {
  vi.stubGlobal('navigator', {
    clipboard: {writeText: vi.fn().mockRejectedValue(new Error('blocked'))},
  });
  render(<TableExport file="test.csv" rows={rows} />);
  fireEvent.click(screen.getByText('Copy to Spreadsheet'));
  const box = (await screen.findByRole('textbox')) as HTMLTextAreaElement;
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe(
    'Item\tCount\nŠator\t2',
  );
  expect(screen.queryByRole('status')).toBeNull();
});
