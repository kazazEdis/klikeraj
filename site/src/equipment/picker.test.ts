import {afterEach, expect, it, vi} from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('treats a blank Picker key as missing', async () => {
  vi.stubEnv('VITE_GOOGLE_PICKER_KEY', '  ');
  const {pickerEnabled, selectResource} = await import('./picker');
  expect(pickerEnabled).toBe(false);
  await expect(
    selectResource('token', 'sheet-00000001', false),
  ).rejects.toThrow('Picker unavailable');
});

it('rejects a different file even if Google returns a successful selection', async () => {
  vi.stubEnv('VITE_GOOGLE_PICKER_KEY', 'test-key');
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123-test.apps.googleusercontent.com');
  vi.stubGlobal('gapi', {
    load: (_name: string, config: {callback: () => void}) => config.callback(),
  });
  const dispose = vi.fn();
  const setFileIds = vi.fn().mockReturnThis();
  const setDeveloperKey = vi.fn().mockReturnThis();
  const setAppId = vi.fn().mockReturnThis();
  vi.stubGlobal('google', {
    picker: {
      Action: {PICKED: 'picked'},
      ViewId: {SPREADSHEETS: 'sheets'},
      DocsViewMode: {LIST: 'list'},
      DocsView: class {
        setFileIds = setFileIds;
        setMode = vi.fn().mockReturnThis();
      },
      PickerBuilder: class {
        setAppId = setAppId;
        setDeveloperKey = setDeveloperKey;
        setOAuthToken = vi.fn().mockReturnThis();
        addView = vi.fn().mockReturnThis();
        setCallback = vi.fn().mockReturnThis();
        build() {
          return {
            dispose,
            setVisible: () =>
              this.setCallback.mock.calls[0][0]({
                action: 'picked',
                docs: [{id: 'different-sheet'}],
              }),
          };
        }
      },
    },
  });
  const {selectResource} = await import('./picker');
  await expect(
    selectResource('token', 'sheet-00000001', false),
  ).rejects.toThrow('Wrong file');
  expect(setFileIds).toHaveBeenCalledWith('sheet-00000001');
  expect(setAppId).toHaveBeenCalledWith('123');
  expect(setDeveloperKey).toHaveBeenCalledWith('test-key');
  expect(dispose).toHaveBeenCalledOnce();
});

it('offers the file and the folder of a shared inventory in one step', async () => {
  vi.stubEnv('VITE_GOOGLE_PICKER_KEY', 'test-key');
  vi.stubGlobal('gapi', {
    load: (_name: string, config: {callback: () => void}) => config.callback(),
  });
  const ids = ['file-000000001', 'folder-0000001'];
  let picked = ids;
  const setFileIds = vi.fn();
  const enableFeature = vi.fn();
  vi.stubGlobal('google', {
    picker: {
      Action: {PICKED: 'picked'},
      Feature: {MULTISELECT_ENABLED: 'multiselect'},
      ViewId: {DOCS: 'all'},
      DocsViewMode: {LIST: 'list'},
      DocsView: class {
        setFileIds = setFileIds;
        setMode = vi.fn();
        setIncludeFolders = vi.fn().mockReturnThis();
        setSelectFolderEnabled = vi.fn();
      },
      PickerBuilder: class {
        setAppId = vi.fn().mockReturnThis();
        setDeveloperKey = vi.fn().mockReturnThis();
        setOAuthToken = vi.fn().mockReturnThis();
        addView = vi.fn().mockReturnThis();
        enableFeature = enableFeature;
        setCallback = vi.fn().mockReturnThis();
        build() {
          return {
            dispose: vi.fn(),
            setVisible: () =>
              this.setCallback.mock.calls[0][0]({
                action: 'picked',
                docs: picked.map((id) => ({id})),
              }),
          };
        }
      },
    },
  });
  const {selectShared} = await import('./picker');
  expect(await selectShared('token', ids)).toEqual(ids);
  expect(setFileIds).toHaveBeenCalledWith(ids.join(','));
  expect(enableFeature).toHaveBeenCalledWith('multiselect');
  picked = [...ids, 'stranger-00001'];
  await expect(selectShared('token', ids)).rejects.toThrow('Wrong file');
});
