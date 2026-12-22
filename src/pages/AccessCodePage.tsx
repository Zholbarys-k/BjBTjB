import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, KeyRound, Loader2, Lock, ShieldAlert, Settings2 } from 'lucide-react';
import { AnimatedBackground } from '../components/AnimatedBackground';
import { useLanguage } from '../hooks/useLanguage';
import { ApiNotConfiguredError, isApiConfigured, verifyAccessCode } from '../services/api';
import { saveUnlockToken } from '../services/storage';
import { formatDuration } from '../services/exportUtils';
import type { AssessmentType } from '../types';

interface AccessCodePageProps {
  assessmentType: AssessmentType;
  onVerified: () => void;
  onBack: () => void;
  onOpenApiSetup: () => void;
}

export function AccessCodePage({
  assessmentType,
  onVerified,
  onBack,
  onOpenApiSetup,
}: AccessCodePageProps) {
  const { t } = useLanguage();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [lockedSec, setLockedSec] = useState(0);

  useEffect(() => {
    if (lockedSec <= 0) return;
    const id = window.setInterval(() => {
      setLockedSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockedSec]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || loading || lockedSec > 0) return;

    if (!isApiConfigured()) {
      setError(t('accessServerRequired'));
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await verifyAccessCode(assessmentType, code.trim());
      if (!res.ok) {
        setError(t('connectionFail'));
        return;
      }
      if (res.verified && res.unlockToken) {
        saveUnlockToken(assessmentType, res.unlockToken);
        onVerified();
        return;
      }
      if (res.locked && res.remainingSec) {
        setLockedSec(res.remainingSec);
        setRemainingAttempts(0);
        setError('');
        setCode('');
        return;
      }
      setRemainingAttempts(typeof res.remainingAttempts === 'number' ? res.remainingAttempts : null);
      setError(t('accessWrong'));
      setCode('');
    } catch (err) {
      if (err instanceof ApiNotConfiguredError) {
        setError(t('accessServerRequired'));
      } else {
        setError(t('connectionFail'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-[calc(100dvh-68px)] items-center justify-center px-4 py-10 text-white">
      <AnimatedBackground />

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-md rounded-3xl border border-white/15 bg-slate-900/75 p-7 shadow-2xl backdrop-blur-2xl sm:p-8"
      >
        <button
          type="button"
          onClick={onBack}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 transition hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('backHome')}
        </button>

        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-lg shadow-purple-500/30">
          {lockedSec > 0 ? <ShieldAlert className="h-7 w-7 text-rose-100" /> : <Lock className="h-7 w-7 text-white" />}
        </div>

        <span className="inline-block rounded-lg bg-purple-500/20 px-2.5 py-1 text-xs font-bold text-purple-200">
          {assessmentType === 'TJB' ? t('tjbShort') : t('bjbShort')}
        </span>

        <h1 className="mt-3 font-display text-2xl font-extrabold text-white">{t('accessTitle')}</h1>
        <p className="mt-1.5 text-sm text-slate-300">{t('accessSubtitle')}</p>

        {!isApiConfigured() && (
          <div className="mt-5 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-3.5 text-xs text-amber-100">
            <p>{t('accessServerRequired')}</p>
            <button
              type="button"
              onClick={onOpenApiSetup}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950 cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t('apiConfigBtn')}
            </button>
          </div>
        )}

        {lockedSec > 0 ? (
          <div className="mt-6 rounded-2xl border border-rose-400/35 bg-rose-500/15 p-5 text-center">
            <p className="text-sm font-bold text-rose-200">{t('accessLockedTitle')}</p>
            <p className="mt-1 text-xs text-rose-100/85">{t('accessLockedDesc')}</p>
            <div className="mt-3 font-mono text-3xl font-extrabold tabular-nums text-white">
              {formatDuration(lockedSec)}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="access-code-field" className="sr-only">
                {t('accessPlaceholder')}
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  id="access-code-field"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t('accessPlaceholder')}
                  className="min-h-[54px] w-full rounded-2xl border border-white/15 bg-white/10 pl-12 pr-4 font-mono text-lg tracking-widest text-white placeholder-slate-400 outline-none transition focus:border-purple-400 focus:ring-2 focus:ring-purple-400/30"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-sm font-medium text-rose-200"
              >
                {error}
                {remainingAttempts !== null && remainingAttempts > 0 && (
                  <span className="ml-1 font-bold">{remainingAttempts}</span>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={!code.trim() || loading}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 to-purple-600 px-6 text-base font-extrabold text-white shadow-xl shadow-purple-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {loading && <Loader2 className="h-5 w-5 animate-spin" />}
              {loading ? t('accessVerifying') : t('accessVerifyBtn')}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
