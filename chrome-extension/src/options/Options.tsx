import { useEffect, useState } from 'react';
import { whoAmI } from '../lib/api';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type ExtensionSettings } from '../lib/settings';

type Status = { kind: 'success' | 'error' | 'info'; text: string } | null;

/** The server address and the API token; "Check connection" asks the server who the token is */
export function Options() {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    void getSettings().then(setSettings);
  }, []);

  const set = (patch: Partial<ExtensionSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setStatus(null);
  };

  const check = async () => {
    setBusy(true);
    setStatus({ kind: 'info', text: 'Checking…' });
    try {
      const me = await whoAmI(settings);
      setStatus({ kind: 'success', text: `Connected as ${me.name ? `${me.name} (${me.email})` : me.email}` });
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : 'Couldn’t connect' });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await saveSettings(settings);
    setSettings(await getSettings());
    await check();
  };

  return (
    <div className="options-root">
      <header>
        <h1>Total Recall</h1>
        <p>
          In Total Recall open Settings → Integrations → Browser extension → Connect, and paste the server address and the token here.
        </p>
      </header>

      <form onSubmit={submit}>
        <label>
          Server address
          <input
            type="url"
            required
            value={settings.apiBaseUrl}
            onChange={(e) => set({ apiBaseUrl: e.target.value })}
            placeholder="https://recall.example.com"
          />
        </label>

        <label>
          API token
          <input
            type="password"
            required
            autoComplete="off"
            value={settings.apiToken}
            onChange={(e) => set({ apiToken: e.target.value })}
            placeholder="tr_…"
          />
        </label>

        <button type="submit" disabled={busy}>
          {busy ? 'Checking…' : 'Save and check connection'}
        </button>
      </form>

      {status && (
        <p role="status" className={`status ${status.kind === 'info' ? '' : status.kind}`}>
          {status.text}
        </p>
      )}
    </div>
  );
}
