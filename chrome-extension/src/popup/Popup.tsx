import { useEffect, useState } from 'react';
import { saveMemory } from '../lib/api';
import { isSavableUrl } from '../lib/capture';
import { MESSAGE_TYPES, type ToastVariant } from '../lib/messages';
import { getSettings } from '../lib/settings';

type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface TabInfo {
  id?: number;
  url: string;
  title: string;
}

async function activeTab(): Promise<TabInfo> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return { id: tab?.id, url: tab?.url ?? '', title: tab?.title ?? '' };
}

function toast(tabId: number | undefined, text: string, variant: ToastVariant) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { type: MESSAGE_TYPES.TOAST, payload: { text, variant } }, () => void chrome.runtime.lastError);
}

/** The toolbar button: save the open page with an optional note */
export function Popup() {
  const [tab, setTab] = useState<TabInfo | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    void activeTab().then(setTab);
    void getSettings().then((s) => setConnected(!!s.apiToken));
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tab) return;
    setStatus('saving');
    setError('');
    try {
      await saveMemory({ kind: 'link', url: tab.url, title: tab.title, note });
      setStatus('success');
      setNote('');
      toast(tab.id, 'Saved to Total Recall', 'success');
    } catch (e) {
      setStatus('error');
      setError(e instanceof Error ? e.message : 'Something went wrong');
    }
  };

  const openOptions = () => chrome.runtime.openOptionsPage();

  return (
    <div className="popup-root">
      <header>
        <h1>Total Recall</h1>
        <p className="subtitle">Save this page, with a note if you like</p>
      </header>

      {connected === false ? (
        <div className="popup-form">
          <p className="status">Connect the extension first: in Total Recall open Settings → Integrations → Browser extension → Connect, then paste the token in the options.</p>
          <button type="button" className="primary" onClick={openOptions}>
            Open options
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="popup-form">
          <label className="field-label">
            Page
            <input type="text" value={tab?.url ?? ''} readOnly className="input" />
          </label>

          <label className="field-label">
            Note
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="textarea"
              placeholder="Why does it matter? What to do with it?"
              rows={3}
            />
          </label>

          <button type="submit" className="primary" disabled={status === 'saving' || !isSavableUrl(tab?.url)}>
            {status === 'saving' ? 'Saving…' : 'Save'}
          </button>

          {tab && !isSavableUrl(tab.url) && <p className="status">Only web pages (http and https) can be saved.</p>}
          {status === 'success' && <p className="status success">Saved.</p>}
          {status === 'error' && <p className="status error">{error}</p>}
        </form>
      )}

      <footer>
        <button type="button" className="link-button" onClick={openOptions}>
          Options
        </button>
      </footer>
    </div>
  );
}
