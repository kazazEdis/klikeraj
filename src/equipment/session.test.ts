import {afterEach, expect, it, vi} from 'vitest';
import {sessionRejected} from './session';

afterEach(() => vi.unstubAllGlobals());

it.each([200, 401, 403, 429, 503])(
  'confirms owner sign-out with a read only (%i)',
  async (status) => {
    const request = vi.fn(async () => Response.json({version: '1'}, {status}));
    vi.stubGlobal('fetch', request);
    expect(await sessionRejected('test', 'sheet-00000001')).toBe(
      status === 401,
    );
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining('fields=version'),
      expect.objectContaining({method: 'GET'}),
    );
  },
);
