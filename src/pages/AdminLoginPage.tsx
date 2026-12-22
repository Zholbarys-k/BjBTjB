import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  GraduationCap,
  KeyRound,
  Loader2,
  Settings2,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AnimatedBackground } from '../components/AnimatedBackground';
import { useLanguage } from '../hooks/useLanguage';
import {
  adminLogin,
  ApiNotConfiguredError,
  isApiConfigured,
  studentGetPortal,
  teacherLogin,
} from '../services/api';
import { setAdminToken } from '../services/storage';
import type { PublicConfig, StudentPortalData } from '../types';

const FALLBACK_CLASSES = ['7 «А»', '8 «А»', '9 «А»', '10 «А»', '10 «Б»', '11 «А»'];

interface AdminLoginPageProps {
  config: PublicConfig | null;
  onSuccess: (token: string) => void;
  onStudentSuccess: (data: StudentPortalData) => void;
  onBack: () => void;
  onOpenApiSetup: () => void;
}

export function AdminLoginPage({
  config,
  onSuccess,
  onStudentSuccess,
  onBack,
  onOpenApiSetup,
}: AdminLoginPageProps) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'student' | 'teacher' | 'admin'>('student');

  // Student fields
  const [studentName, setStudentName] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [customClass, setCustomClass] = useState('');

  // Teacher fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Admin field
  const [code, setCode] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const classOptions =
    config?.classes && config.classes.length > 0
      ? config.classes.map((c) => c.name)
      : FALLBACK_CLASSES;

  const resolvedStudentClass =
    studentClass === '__custom__' ? customClass.trim() : studentClass.trim();

  const canSubmit =
    mode === 'student'
      ? studentName.trim().split(/\s+/).filter(Boolean).length >= 2 &&
        resolvedStudentClass.length > 0
      : mode === 'teacher'
        ? Boolean(username.trim() && password)
        : Boolean(code.trim());

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || !canSubmit) return;

    if (!isApiConfigured()) {
      setError(t('serverNotConfiguredTitle'));
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (mode === 'student') {
        const res = await studentGetPortal(
          studentName.trim().replace(/\s+/g, ' '),
          resolvedStudentClass
        );
        if (res.ok && res.student && res.myStats && res.myAttempts && res.rankings) {
          onStudentSuccess({
            student: res.student,
            myStats: res.myStats,
            myAttempts: res.myAttempts,
            rankings: res.rankings,
            subjects: res.subjects || [],
            showAnswers: Boolean(res.showAnswers),
          });
          return;
        }
        setError(res.message || t('connectionFail'));
        return;
      }

      const res =
        mode === 'teacher'
          ? await teacherLogin(username.trim(), password)
          : await adminLogin(code.trim());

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
          {mode === 'student' ? (
            <GraduationCap className="h-7 w-7 text-white" />
          ) : mode === 'teacher' ? (
            <UserCheck className="h-7 w-7 text-white" />
          ) : (
            <ShieldCheck className="h-7 w-7 text-white" />
          )}
        </div>

        <h1 className="font-display text-2xl font-extrabold">{t('loginTitle')}</h1>
        <p className="mt-1.5 text-sm text-slate-300">{t('loginSubtitle')}</p>

        {/* 3 Role Tabs */}
        <div className="mt-5 grid grid-cols-3 gap-1.5 rounded-2xl border border-white/15 bg-white/5 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('student');
              setError('');
            }}
            className={`min-h-[40px] rounded-xl text-xs font-extrabold transition cursor-pointer ${
              mode === 'student'
                ? 'bg-cyan-600 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t('roleStudentTab')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('teacher');
              setError('');
            }}
            className={`min-h-[40px] rounded-xl text-xs font-extrabold transition cursor-pointer ${
              mode === 'teacher'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t('roleTeacherTab')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setError('');
            }}
            className={`min-h-[40px] rounded-xl text-xs font-extrabold transition cursor-pointer ${
              mode === 'admin'
                ? 'bg-purple-600 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t('roleAdminTab')}
          </button>
        </div>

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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'student' && (
            <>
              <div>
                <label htmlFor="portal-fullname" className="mb-1.5 block text-xs font-bold text-slate-300">
                  {t('fullNameLabel')}
                </label>
                <input
                  id="portal-fullname"
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder={t('fullNamePlaceholder')}
                  autoFocus
                  className="min-h-[50px] w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-base text-white placeholder-slate-400 outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/30"
                />
              </div>
              <div>
                <label htmlFor="portal-class" className="mb-1.5 block text-xs font-bold text-slate-300">
                  {t('classLabel')}
                </label>
                <select
                  id="portal-class"
                  value={studentClass}
                  onChange={(e) => setStudentClass(e.target.value)}
                  className="min-h-[50px] w-full rounded-2xl border border-white/15 bg-slate-800 px-4 text-base text-white outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/30"
                >
                  <option value="">{t('classSelectPlaceholder')}</option>
                  {classOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__custom__">{t('classCustomOption')}</option>
                </select>
                {studentClass === '__custom__' && (
                  <input
                    type="text"
                    value={customClass}
                    onChange={(e) => setCustomClass(e.target.value)}
                    placeholder={t('classCustomPlaceholder')}
                    className="mt-2.5 min-h-[46px] w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-sm text-white placeholder-slate-400 outline-none focus:border-cyan-400"
                  />
                )}
              </div>
            </>
          )}

          {mode === 'teacher' && (
            <>
              <div>
                <label htmlFor="teacher-username" className="mb-1.5 block text-xs font-bold text-slate-300">
                  {t('teacherUsernameLabel')}
                </label>
                <input
                  id="teacher-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t('teacherUsernamePlaceholder')}
                  autoFocus
                  autoComplete="username"
                  className="min-h-[50px] w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-base text-white placeholder-slate-400 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30"
                />
              </div>
              <div>
                <label htmlFor="teacher-password" className="mb-1.5 block text-xs font-bold text-slate-300">
                  {t('teacherPasswordLabel')}
                </label>
                <input
                  id="teacher-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('teacherPasswordPlaceholder')}
                  autoComplete="current-password"
                  className="min-h-[50px] w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-base text-white placeholder-slate-400 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30"
                />
              </div>
            </>
          )}

          {mode === 'admin' && (
            <div>
              <label htmlFor="admin-code-input" className="mb-1.5 block text-xs font-bold text-slate-300">
                {t('adminCodePlaceholder')}
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-code-input"
                  type="password"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t('adminCodePlaceholder')}
                  autoFocus
                  autoComplete="current-password"
                  className="min-h-[52px] w-full rounded-2xl border border-white/15 bg-white/10 pl-11 pr-4 text-base text-white placeholder-slate-400 outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-400/30"
                />
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-sm font-medium text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit || loading}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-base font-extrabold text-white shadow-xl shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-45 cursor-pointer"
          >
            {loading && <Loader2 className="h-5 w-5 animate-spin" />}
            {mode === 'student' ? t('studentLoginBtn') : t('adminLoginBtn')}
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
