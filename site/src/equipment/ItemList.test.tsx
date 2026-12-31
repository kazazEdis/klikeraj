import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {draftItems, ItemList} from './ItemList';
import {empty} from './register';

it('allocates unused tags and keeps separate copies of the same item', () => {
  const existing = draftItems([], ['Book', 'Camera', 'Bag']);
  expect(
    draftItems([existing[0], existing[2]], ['Atlas', 'Atlas']).map(
      (x) => x.tag,
    ),
  ).toEqual(['02', '04']);
});

it('blocks duplicate tags and commits the reviewed list in one save', () => {
  const commit = vi.fn();
  const data = {...empty, tools: draftItems([], ['Book'])};
  render(
    <ItemList data={data} commit={commit} run={(action) => void action()} />,
  );
  fireEvent.change(screen.getByRole('textbox', {name: /Item names/}), {
    target: {value: 'Camera\n\n Camera '},
  });
  fireEvent.click(screen.getByText('Review items (2)'));
  const tags = screen.getAllByLabelText('Item tag');
  fireEvent.change(tags[0], {target: {value: '01'}});
  const save = screen.getByText('Save items (2)');
  expect(save.hasAttribute('disabled')).toBe(true);
  fireEvent.change(tags[0], {target: {value: 'CAM'}});
  fireEvent.change(tags[1], {target: {value: 'cam'}});
  expect(save.hasAttribute('disabled')).toBe(true);
  fireEvent.change(tags[1], {target: {value: 'CAM2'}});
  fireEvent.click(save);
  expect(commit).toHaveBeenCalledOnce();
  expect(commit.mock.calls[0][0]).toMatchObject({
    dirty: true,
    tools: [
      {tag: '01'},
      {tag: 'CAM', model: 'Camera'},
      {tag: 'CAM2', model: 'Camera'},
    ],
  });
});
