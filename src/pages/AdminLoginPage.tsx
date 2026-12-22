import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Loader2, Settings2, ShieldCheck } from 'lucide-react';
import { AnimatedBackground } from '../components/AnimatedBackground';
import { useLanguage } from '../hooks/useLanguage';
import { adminLogin, ApiNotConfiguredError, isApiConfigured } from '../services/api';
import { setAdminToken } from '../services/storage';

interface AdminLoginPageProps {
  onSuccess: (token: string) => void;
  onBack: () => void;
  onOpenApiSetup: () => void;
}

export function AdminLoginPage({ onSuccess, onBack, onOpenApiSetup }: AdminLoginPageProps) {
  const { t } = useLanguage();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || loading) return;

    if (!isApiConfigured()) {
      setError(t('serverNotConfiguredTitle'));
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await adminLogin(code.trim());
      if (res.ok && res.adminToken) {
        setAdminToken(res.adminToken);
        onSuccess(res.adminToken);
        return;
      }
      setError(res.message || t('connectionFail'));
    } catch (err) {
      if (err instanceof ApiNotConfiguredError) setError(t('serverNotConfiguredTitle'));
      else setError(t('connectionFail'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-[calc(100dvh-68px)] items-center justify-center px-4 py-10 text-white">
      <AnimatedBackground />

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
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

        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-indigo-500/30">
          <ShieldCheck className="h-7 w-7 text-white" />
        </div>

        <h1 className="font-display text-2xl font-extrabold">{t('adminLoginTitle')}</h1>
        <p className="mt-1.5 text-sm text-slate-300">{t('adminLoginSubtitle')}</p>

        {!isApiConfigured() && (
          <div className="mt-4 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-3.5 text-xs text-amber-100">
            <p>{t('serverNotConfiguredDesc')}</p>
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

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t('adminCodePlaceholder')}
            autoFocus
            autoComplete="current-password"
            className="min-h-[52px] w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-base text-white placeholder-slate-400 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30"
          />

          {error && (
            <div role="alert" className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-sm font-medium text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!code.trim() || loading}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-base font-extrabold text-white shadow-xl shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-45 cursor-pointer"
          >
            {loading && <Loader2 className="h-5 w-5 animate-spin" />}
            {t('adminLoginBtn')}
          </button>
        </form>

        <div className="mt-5 flex justify-end border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onOpenApiSetup}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            {t('apiConfigBtn')}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
