export interface ExtensionSettings {
  /** The Total Recall server, e.g. https://recall.example.com */
  apiBaseUrl: string;
  /** A personal API token (Settings → Integrations → Browser extension → Connect) */
  apiToken: string;
}

export const SETTINGS_STORAGE_KEY = 'totalRecallSettings';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiBaseUrl: 'http://localhost:3000',
  apiToken: '',
};

// Local storage, not sync: the token stays on this device
export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  const stored = result[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.local.set({
    [SETTINGS_STORAGE_KEY]: { apiBaseUrl: normalizeBaseUrl(settings.apiBaseUrl), apiToken: settings.apiToken.trim() },
  });
}

export function normalizeBaseUrl(url: string) {
  return url.trim().replace(/\/+$/, '');
}
