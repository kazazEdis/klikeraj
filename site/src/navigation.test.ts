import {act, renderHook} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {useNavigation} from './navigation';
import {useUnsaved} from './unsaved';
import {useOwnerSession} from './equipment/useOwnerSession';

afterEach(() => {
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each(['/', '/hr/'])(
  'keeps the session across %s navigation without extending expiry',
  (home) => {
    vi.useFakeTimers();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const tracker = home + 'inventory-tracker/';
    history.replaceState(null, '', tracker);
    const {result} = renderHook(() => ({
      ...useNavigation(),
      ...useOwnerSession(),
    }));
    act(() => result.current.updateToken('demo'));
    const link = document.createElement('a');
    link.href = home;
    document.body.append(link);
    act(() => link.click());
    link.remove();
    expect(result.current.equipment).toBe(false);
    act(() => vi.advanceTimersByTime(54 * 60000));
    act(() => result.current.navigate(tracker));
    expect(result.current.equipment).toBe(true);
    expect(result.current.token).toBe('demo');
    act(() => vi.advanceTimersByTime(60000));
    expect(result.current.token).toBe('');
  },
);

it.each(['/ledgers/', '/hr/ledgers/'])(
  'returns from the inventory ledger to %s without losing the session',
  (path) => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    history.replaceState(null, '', path);
    const {result} = renderHook(() => ({
      ...useNavigation(),
      ...useOwnerSession(),
    }));
    act(() => result.current.updateToken('demo'));
    act(() => result.current.navigate(path + '?type=inventory'));
    expect(result.current).toMatchObject({equipment: true, loans: false});
    const link = document.createElement('a');
    link.href = path;
    document.body.append(link);
    act(() => link.click());
    link.remove();
    expect(result.current).toMatchObject({equipment: false, loans: true, token: 'demo'});
    expect(location.search).toBe('');
  },
);

it('restores the open ledger from history without exposing its ID', () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  history.replaceState(null, '', '/ledgers/');
  const first = renderHook(useNavigation);
  act(() => first.result.current.openLedger('abc'));
  expect(first.result.current.ledger).toBe('abc');
  expect(location.href).not.toContain('abc');
  first.unmount();
  const {result} = renderHook(useNavigation);
  expect(result.current.ledger).toBe('abc');
  history.replaceState(null, '', '/ledgers/');
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
  expect(result.current).toMatchObject({ledger: '', loans: true});
});

it('keeps a form with typed values open unless leaving is confirmed', () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  history.replaceState({ledger: 'abc'}, '', '/ledgers/');
  const {result} = renderHook(() => ({
    ...useNavigation(),
    ...useUnsaved(true, 'Discard?'),
  }));
  act(() => result.current.mark());
  history.replaceState(null, '', '/ledgers/');
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
  expect(result.current.ledger).toBe('abc');
  expect(history.state).toEqual({ledger: 'abc'});
  act(() => result.current.navigate('/'));
  expect(location.pathname).toBe('/ledgers/');
  ask.mockReturnValue(true);
  act(() => result.current.navigate('/'));
  expect(result.current).toMatchObject({ledger: '', loans: false});
  expect(ask).toHaveBeenCalledTimes(3);
});
