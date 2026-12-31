import {client} from './google';
const key: string = import.meta.env.VITE_GOOGLE_PICKER_KEY?.trim() ?? '';
export const pickerEnabled = !!key;

declare const gapi: {
  load: (
    name: string,
    config: {
      callback: () => void;
      onerror: () => void;
      timeout: number;
      ontimeout: () => void;
    },
  ) => void;
};
async function ready() {
  if (typeof gapi === 'undefined')
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://apis.google.com/js/api.js';
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.append(script);
    });
  await new Promise<void>((resolve, reject) =>
    gapi.load('picker', {
      callback: resolve,
      onerror: reject,
      timeout: 15000,
      ontimeout: reject,
    }),
  );
}

// A shared Drive permission alone may not authorize this app under drive.file.
export async function selectResource(
  token: string,
  id: string,
  folder: boolean,
) {
  const [chosen] = await choose(
    token,
    id ? [id] : [],
    folder ? 'FOLDERS' : 'SPREADSHEETS',
  );
  return chosen;
}
// The file and the photo folder of a shared inventory, in one step.
export function selectShared(token: string, ids: string[]) {
  return choose(token, ids, 'DOCS');
}
async function choose(
  token: string,
  ids: string[],
  kind: 'FOLDERS' | 'SPREADSHEETS' | 'DOCS',
) {
  if (!key) throw Error('Picker unavailable');
  await ready();
  const view = new google.picker.DocsView(google.picker.ViewId[kind]);
  if (ids.length) view.setFileIds(ids.join(','));
  view.setMode(google.picker.DocsViewMode.LIST);
  if (kind !== 'SPREADSHEETS')
    view.setIncludeFolders(true).setSelectFolderEnabled(true);
  return new Promise<string[]>((resolve, reject) => {
    const builder = new google.picker.PickerBuilder()
      .setAppId(client.split('-')[0])
      .setDeveloperKey(key)
      .setOAuthToken(token)
      .addView(view);
    if (ids.length > 1)
      builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
    const picker = builder
      .setCallback((result) => {
        if (result.action === google.picker.Action.PICKED) {
          picker.dispose();
          const chosen = (result.docs ?? []).map((x) => x.id);
          if (
            chosen.length &&
            (!ids.length || chosen.every((id) => ids.includes(id)))
          )
            resolve(chosen);
          else reject(Error('Wrong file'));
        } else if (result.action === google.picker.Action.CANCEL) {
          picker.dispose();
          reject(Error('Cancelled'));
        }
      })
      .build();
    picker.setVisible(true);
  });
}
