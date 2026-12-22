import { useState } from 'react';
import { CheckCircle2, Loader2, Plug, Trash2, XCircle } from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import { getStoredApiUrl, setStoredApiUrl } from '../services/storage';
import { pingServer } from '../services/api';
import { ModalDialog } from './ModalDialog';

interface ServerSetupModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ServerSetupModal({ open, onClose, onSaved }: ServerSetupModalProps) {
  const { t } = useLanguage();
  const [url, setUrl] = useState<string>(() => getStoredApiUrl());
  const [status, setStatus] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleTestAndSave = async () => {
    const cleaned = url.trim();
    if (!cleaned) {
      setStatus('error');
      setMessage(t('connectionFail'));
      return;
    }
    setStatus('testing');
    setMessage(t('testingConnection'));
    try {
      const res = await pingServer(cleaned);
      if (res.ok && res.service) {
        setStoredApiUrl(cleaned);
        setStatus('ok');
        setMessage(t('connectionOk'));
        onSaved();
        window.setTimeout(onClose, 700);
      } else {
        setStatus('error');
        setMessage(t('connectionFail'));
      }
    } catch {
      setStatus('error');
      setMessage(t('connectionFail'));
    }
  };

  const handleClear = () => {
    setStoredApiUrl('');
    setUrl('');
    setStatus('idle');
    setMessage('');
    onSaved();
  };

  return (
    <ModalDialog open={open} onClose={onClose} title={t('serverSetupModalTitle')}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3.5 text-sm text-[var(--text-secondary)]">
          <Plug className="mt-0.5 h-5 w-5 shrink-0 text-indigo-500" />
          <p>{t('serverSetupHint')}</p>
        </div>

        <div>
          <label htmlFor="gas-url-input" className="mb-1.5 block text-sm font-semibold text-[var(--text-primary)]">
            Google Apps Script Web App URL
          </label>
          <input
            id="gas-url-input"
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setStatus('idle');
              setMessage('');
            }}
            placeholder={t('serverSetupPlaceholder')}
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-3 font-mono text-xs text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
            autoFocus
          />
        </div>

        {status !== 'idle' && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium ${
              status === 'testing'
                ? 'border-sky-500/30 bg-sky-500/10 text-sky-700'
                : status === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700'
            }`}
          >
            {status === 'testing' && <Loader2 className="h-4 w-4 animate-spin" />}
            {status === 'ok' && <CheckCircle2 className="h-4 w-4" />}
            {status === 'error' && <XCircle className="h-4 w-4" />}
            <span>{message}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--surface-border)] px-3.5 text-sm font-semibold text-[var(--text-secondary)] transition hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            {t('clearUrl')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl border border-[var(--surface-border)] px-4 text-sm font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleTestAndSave}
              disabled={status === 'testing'}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {status === 'testing' && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('saveAndTest')}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
