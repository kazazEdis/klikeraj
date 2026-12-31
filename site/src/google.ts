// Google sign-in and requests shared by the inventory and the ledger sync.
const scope = 'https://www.googleapis.com/auth/drive.file';
export const client: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
export const configured = /^\d+[\w-]*\.apps\.googleusercontent\.com$/.test(
  client,
);

let loading: Promise<void> | undefined;
export function loadGoogle() {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    if (typeof google !== 'undefined' && google.accounts?.oauth2) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(Error());
    };
    document.head.append(script);
  });
  return loading;
}
export function signIn(clientId: string, resume = false, account?: string) {
  return new Promise<string>((resolve, reject) => {
    google.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        login_hint: account,
        callback: (result) =>
          result.access_token ? resolve(result.access_token) : reject(Error()),
        error_callback: reject,
      })
      .requestAccessToken({prompt: resume ? '' : 'select_account'});
  });
}
export async function request(token: string, url: string, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + token},
    body:
      body instanceof Blob
        ? body
        : body
          ? new Blob([JSON.stringify(body)], {type: 'application/json'})
          : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(String(response.status));
  return response;
}
export async function identity(token: string) {
  const response = await request(
    token,
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,permissionId)',
  );
  const {user} = await response.json();
  const actor = user?.emailAddress || user?.permissionId;
  if (typeof actor !== 'string' || !actor.trim() || actor.length > 254)
    throw Error('Unavailable');
  return actor.trim();
}
