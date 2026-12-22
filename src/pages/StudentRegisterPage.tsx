import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, BookOpen, GraduationCap, Loader2, ShieldAlert, User } from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import { ApiNotConfiguredError, startAttempt } from '../services/api';
import { getUnlockToken } from '../services/storage';
import type { ActiveAttempt, AssessmentType, PublicConfig, StudentQuestion } from '../types';

const FALLBACK_CLASSES = [
  '7 «А»', '8 «А»', '9 «А»', '10 «А»', '10 «Б»', '11 «А»',
];

interface StudentRegisterPageProps {
  assessmentType: AssessmentType;
  config: PublicConfig | null;
  selectedSubjectId: string;
  onSelectSubject: (subjectId: string) => void;
  onStartExam: (payload: {
    attempt: ActiveAttempt;
    questions: StudentQuestion[];
    serverTimeOffsetMs: number;
  }) => void;
  onBack: () => void;
  onOpenApiSetup: () => void;
}

export function StudentRegisterPage({
  assessmentType,
  config,
  selectedSubjectId,
  onSelectSubject,
  onStartExam,
  onBack,
  onOpenApiSetup,
}: StudentRegisterPageProps) {
  const { t, lang } = useLanguage();
  const [fullName, setFullName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [selectedClass, setSelectedClass] = useState('');
  const [customClass, setCustomClass] = useState('');
  const [classTouched, setClassTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [blockedMode, setBlockedMode] = useState<string | null>(null);

  const subjects = config?.subjects && config.subjects.length > 0
    ? config.subjects
    : [{ id: 'informatics', nameKk: 'Информатика', nameRu: 'Информатика', active: true, order: 1 }];
  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0];
  const classOptions = config?.classes && config.classes.length > 0
    ? config.classes.map((c) => c.name)
    : FALLBACK_CLASSES;

  const nameWords = fullName.trim().split(/\s+/).filter(Boolean);
  const isNameValid = nameWords.length >= 2;
  const resolvedClass = selectedClass === '__custom__' ? customClass.trim() : selectedClass.trim();
  const isClassValid = resolvedClass.length > 0;
  const canSubmit = isNameValid && isClassValid && !loading;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNameTouched(true);
    setClassTouched(true);
    if (!canSubmit) return;

    setLoading(true);
    setErrorMsg('');
    setBlockedMode(null);

    try {
      const unlockToken = getUnlockToken(assessmentType);
      const res = await startAttempt({
        assessmentType,
        fullName: fullName.trim().replace(/\s+/g, ' '),
        className: resolvedClass,
        subjectId: currentSubject.id,
        unlockToken,
      });

      if (!res.ok) {
        if (res.error === 'ATTEMPT_BLOCKED_VIOLATION') {
          setBlockedMode('violation');
          setErrorMsg(res.message || t('blockedReloadMsg'));
          return;
        }
        if (res.error === 'ALREADY_SUBMITTED') {
          setBlockedMode('already');
          setErrorMsg(res.message || t('blockedAlreadyMsg'));
          return;
        }
        setErrorMsg(res.message || t('connectionFail'));
        return;
      }

      if (res.attempt && res.questions) {
        const offsetMs = typeof res.serverTimeMs === 'number' ? res.serverTimeMs - Date.now() : 0;
        onStartExam({
          attempt: res.attempt,
          questions: res.questions,
          serverTimeOffsetMs: offsetMs,
        });
      }
    } catch (err) {
      if (err instanceof ApiNotConfiguredError) {
        setErrorMsg(t('serverNotConfiguredTitle'));
      } else {
        setErrorMsg(t('connectionFail'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('backHome')}
      </button>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="surface-card overflow-hidden rounded-3xl shadow-xl"
      >
        <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-6 py-6 text-white sm:px-8">
          <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            {assessmentType === 'TJB' ? t('tjbShort') : t('bjbShort')} — {lang === 'kk' ? currentSubject.nameKk : currentSubject.nameRu}
          </span>
          <h1 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">{t('regTitle')}</h1>
          <p className="mt-1 text-sm text-indigo-100">{t('regSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6 sm:p-8" noValidate>
          {/* Full Name */}
          <div>
            <label htmlFor="student-fullname" className="block text-sm font-bold text-[var(--text-primary)]">
              {t('fullNameLabel')} <span className="text-rose-500">*</span>
            </label>
            <span id="fullname-hint" className="mt-0.5 block text-xs text-[var(--text-muted)]">
              {t('fullNameHint')}
            </span>
            <div className="relative mt-2">
              <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                id="student-fullname"
                type="text"
                required
                autoFocus
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                onBlur={() => setNameTouched(true)}
                aria-invalid={nameTouched && !isNameValid ? 'true' : 'false'}
                aria-describedby={nameTouched && !isNameValid ? 'fullname-hint fullname-error' : 'fullname-hint'}
                placeholder={t('fullNamePlaceholder')}
                className={`min-h-[50px] w-full rounded-xl border bg-[var(--surface-elevated)] pl-10 pr-4 text-sm font-medium text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${
                  nameTouched && !isNameValid
                    ? 'border-rose-500 ring-2 ring-rose-500/15'
                    : nameTouched && isNameValid
                      ? 'border-emerald-500'
                      : 'border-[var(--surface-border)]'
                }`}
              />
            </div>
            {nameTouched && !isNameValid && (
              <p id="fullname-error" role="alert" className="mt-1.5 text-xs font-semibold text-rose-600">
                {t('fullNameError')}
              </p>
            )}
          </div>

          {/* Class */}
          <div>
            <label htmlFor="student-class" className="block text-sm font-bold text-[var(--text-primary)]">
              {t('classLabel')} <span className="text-rose-500">*</span>
            </label>
            <span id="class-hint" className="mt-0.5 block text-xs text-[var(--text-muted)]">
              {t('classHint')}
            </span>
            <div className="relative mt-2">
              <GraduationCap className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <select
                id="student-class"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                onBlur={() => setClassTouched(true)}
                aria-invalid={classTouched && !isClassValid ? 'true' : 'false'}
                aria-describedby="class-hint"
                className={`min-h-[50px] w-full rounded-xl border bg-[var(--surface-elevated)] pl-10 pr-4 text-sm font-medium text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${
                  classTouched && !isClassValid
                    ? 'border-rose-500'
                    : 'border-[var(--surface-border)]'
                }`}
              >
                <option value="">{t('classSelectPlaceholder')}</option>
                {classOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__custom__">{t('classCustomOption')}</option>
              </select>
            </div>

            {selectedClass === '__custom__' && (
              <input
                type="text"
                value={customClass}
                onChange={(e) => setCustomClass(e.target.value)}
                onBlur={() => setClassTouched(true)}
                placeholder={t('classCustomPlaceholder')}
                className="mt-2.5 min-h-[48px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-4 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            )}

            {classTouched && !isClassValid && (
              <p role="alert" className="mt-1.5 text-xs font-semibold text-rose-600">
                {t('classError')}
              </p>
            )}
          </div>

          {/* Subject & Assessment Type */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3.5">
              <label htmlFor="student-subject" className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('subjectFieldLabel')}
              </label>
              {subjects.length > 1 ? (
                <select
                  id="student-subject"
                  value={currentSubject.id}
                  onChange={(e) => onSelectSubject(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2.5 py-1.5 text-sm font-bold text-[var(--text-primary)] outline-none focus:border-indigo-500"
                >
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {lang === 'kk' ? sub.nameKk : sub.nameRu}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                  <BookOpen className="h-4 w-4 text-indigo-500" />
                  {lang === 'kk' ? currentSubject.nameKk : currentSubject.nameRu}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('assessmentTypeLabel')}
              </div>
              <div className="mt-1 text-sm font-bold text-indigo-600">
                {assessmentType === 'TJB' ? t('tjbShort') : t('bjbShort')}
                {assessmentType === 'TJB' && (
                  <span className="ml-1.5 text-xs font-medium text-[var(--text-muted)]">
                    (50/50)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Rules Card */}
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              {t('rulesTitle')}
            </div>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
              <li>• {t('rule1')}</li>
              <li>• {t('rule2')}</li>
              <li>• {t('rule3')}</li>
              <li>• {t('rule4')}</li>
            </ul>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200"
            >
              {blockedMode && (
                <p className="mb-1 font-extrabold">{t('blockedTitle')}</p>
              )}
              <p>{errorMsg}</p>
              {errorMsg === t('serverNotConfiguredTitle') && (
                <button
                  type="button"
                  onClick={onOpenApiSetup}
                  className="mt-2 inline-flex rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  {t('apiConfigBtn')}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-6 text-base font-extrabold text-white shadow-xl shadow-indigo-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {loading && <Loader2 className="h-5 w-5 animate-spin" />}
            {loading
              ? t('startingExam')
              : lang === 'kk'
                ? t('startExamBtn')
                : t('startExamBtn')}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
