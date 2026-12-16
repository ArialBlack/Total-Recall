import { captureData, imageFileName, type Capture } from './capture';
import { getSettings, normalizeBaseUrl, type ExtensionSettings } from './settings';

/** Total Recall's /api/v1 with a personal API token */

export class ApiError extends Error {}

const CONNECT_HINT = 'Connect the extension: Total Recall → Settings → Integrations → Browser extension, then paste the token in the extension options';

async function request<T>(settings: ExtensionSettings, path: string, init: RequestInit = {}): Promise<T> {
  const base = normalizeBaseUrl(settings.apiBaseUrl);
  if (!base || !settings.apiToken.trim()) throw new ApiError(CONNECT_HINT);
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${settings.apiToken.trim()}` },
    });
  } catch {
    throw new ApiError(`Can’t reach ${base} — check the server address`);
  }
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (res.status === 401) throw new ApiError('The token is wrong or revoked — make a new one in Settings → Integrations');
  throw new ApiError(body?.error ?? `The server answered ${res.status}`);
}

/** Who the token belongs to ("Check connection"); `settings` — values not saved yet */
export async function whoAmI(settings?: ExtensionSettings) {
  return request<{ name?: string; email: string }>(settings ?? (await getSettings()), '/me');
}

/** Saves a capture; an image is downloaded here (the page's cookies and referrer apply) */
export async function saveMemory(capture: Capture, imageUrl?: string): Promise<{ id: string }> {
  const settings = await getSettings();
  const data = captureData(capture);
  if (capture.kind !== 'image') {
    return request(settings, '/memories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  }
  if (!imageUrl) throw new ApiError('No picture to save');
  const img = await fetch(imageUrl).catch(() => null);
  if (!img?.ok) throw new ApiError('Couldn’t download the picture');
  const blob = await img.blob();
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  form.append('files', blob, imageFileName(imageUrl, img.headers.get('content-type')));
  return request(settings, '/memories', { method: 'POST', body: form });
}
