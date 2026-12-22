import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  CloudOff,
  Loader2,
  Send,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { CodeBlock } from '../components/CodeBlock';
import { ModalDialog } from '../components/ModalDialog';
import { ProgressBar } from '../components/ProgressBar';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAntiCheat } from '../hooks/useAntiCheat';
import { useExamTimer } from '../hooks/useExamTimer';
import { useLanguage } from '../hooks/useLanguage';
import {
  logViolation,
  saveAnswers,
  sendBeaconEvent,
  sendHeartbeat,
  submitAttempt,
} from '../services/api';
import { clearExamSnapshot, saveExamSnapshot } from '../services/storage';
import type {
  ActiveAttempt,
  AnswerValue,
  StudentQuestion,
  SubmissionSummary,
} from '../types';

interface ExamPageProps {
  attempt: ActiveAttempt;
  questions: StudentQuestion[];
  initialAnswers: Record<string, AnswerValue>;
  initialTimes: Record<string, number>;
  initialIndex: number;
  initialViolationCount: number;
  maxWarnings?: number;
  serverTimeOffsetMs: number;
  onFinish: (summary: SubmissionSummary) => void;
}

type SaveState = 'saved' | 'saving' | 'offline' | 'error';

export function ExamPage({
  attempt,
  questions,
  initialAnswers,
  initialTimes,
  initialIndex,
  initialViolationCount,
  maxWarnings = 3,
  serverTimeOffsetMs,
  onFinish,
}: ExamPageProps) {
  const { lang, t } = useLanguage();
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(initialAnswers);
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>(initialTimes);
  const [currentIndex, setCurrentIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, questions.length - 1))
  );
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [warningOpen, setWarningOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [violationCount, setViolationCount] = useState(initialViolationCount);

  const answersRef = useRef(answers);
  const timesRef = useRef(questionTimes);
  const indexRef = useRef(currentIndex);
  const isSubmittingRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const qEnteredAtRef = useRef<number>(Date.now());
  const violationCountRef = useRef(initialViolationCount);

  answersRef.current = answers;
  timesRef.current = questionTimes;
  indexRef.current = currentIndex;
  violationCountRef.current = violationCount;

  const currentQuestion = questions[currentIndex];

  // Track time spent on current question
  const flushCurrentQuestionTime = useCallback(() => {
    const q = questions[indexRef.current];
    if (!q) return timesRef.current;
    const elapsedSec = Math.max(0, Math.round((Date.now() - qEnteredAtRef.current) / 1000));
    qEnteredAtRef.current = Date.now();
    if (elapsedSec <= 0) return timesRef.current;
    const updated = {
      ...timesRef.current,
      [q.id]: (timesRef.current[q.id] || 0) + elapsedSec,
    };
    timesRef.current = updated;
    setQuestionTimes(updated);
    return updated;
  }, [questions]);

  const persistLocalSnapshot = useCallback(
    (pendingSync: boolean, cleanlyExited = false) => {
      saveExamSnapshot({
        attempt,
        questions,
        answers: answersRef.current,
        questionTimes: timesRef.current,
        currentIndex: indexRef.current,
        serverTimeOffsetMs,
        pendingSync,
        cleanlyExited,
        violationCount: violationCountRef.current,
      });
    },
    [attempt, questions, serverTimeOffsetMs]
  );

  // Sync answers reliably to server — only show "saved" after server confirms!
  const syncAnswersToServer = useCallback(async () => {
    if (isSubmittingRef.current) return;
    if (!navigator.onLine) {
      setIsOnline(false);
      setSaveState('offline');
      persistLocalSnapshot(true, false);
      return;
    }

    setSaveState('saving');
    try {
      const res = await saveAnswers({
        attemptId: attempt.attemptId,
        sessionToken: attempt.sessionToken,
        answers: answersRef.current,
        questionTimes: timesRef.current,
      });
      if (res.ok && res.expired) {
        await handleFinalSubmit('time_expired');
        return;
      }
      if (res.ok && res.saved) {
        dirtyRef.current = false;
        setSaveState('saved');
        persistLocalSnapshot(false, false);
      } else if (res.ok && res.status && res.status !== 'in_progress') {
        clearExamSnapshot();
        onFinish({
          attemptId: attempt.attemptId,
          fullName: attempt.fullName,
          className: attempt.className,
          assessmentType: attempt.assessmentType,
          variant: attempt.variant,
          status: res.status as SubmissionSummary['status'],
          violationReason: '',
          startedAt: attempt.startedAt,
          finishedAt: new Date().toISOString(),
          durationSec: 0,
          showScore: false,
          showAnswers: false,
        });
      } else {
        setSaveState('error');
        persistLocalSnapshot(true, false);
      }
    } catch {
      setSaveState(navigator.onLine ? 'error' : 'offline');
      persistLocalSnapshot(true, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, onFinish, persistLocalSnapshot]);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    persistLocalSnapshot(true, false);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void syncAnswersToServer();
    }, 650);
  }, [persistLocalSnapshot, syncAnswersToServer]);

  const handleFinalSubmit = useCallback(
    async (reason: 'manual' | 'time_expired' | 'violation') => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      setSubmitting(true);
      setConfirmOpen(false);
      setWarningOpen(false);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);

      const finalTimes = flushCurrentQuestionTime();
      persistLocalSnapshot(true, true);

      try {
        const res = await submitAttempt({
          attemptId: attempt.attemptId,
          sessionToken: attempt.sessionToken,
          answers: answersRef.current,
          questionTimes: finalTimes,
          submitReason: reason,
        });
        if (res.ok && res.summary) {
          clearExamSnapshot();
          onFinish(res.summary);
          return;
        }
      } catch {
        // Keep snapshot so reconnect/reopen can sync later without losing answers!
      }

      // Fallback summary if offline during submit (clearly marked status)
      onFinish({
        attemptId: attempt.attemptId,
        fullName: attempt.fullName,
        className: attempt.className,
        assessmentType: attempt.assessmentType,
        variant: attempt.variant,
        status: reason === 'violation' ? 'violation' : reason === 'time_expired' ? 'auto_submitted' : 'completed',
        violationReason: reason === 'manual' ? '' : reason,
        startedAt: attempt.startedAt,
        finishedAt: new Date().toISOString(),
        durationSec: Math.round((Date.now() - new Date(attempt.startedAt).getTime()) / 1000),
        showScore: false,
        showAnswers: false,
      });
    },
    [attempt, flushCurrentQuestionTime, maxWarnings, onFinish, persistLocalSnapshot]
  );

  // Timer hook
  const timer = useExamTimer({
    expiresAtIso: attempt.expiresAt,
    serverTimeOffsetMs,
    active: !submitting,
    onExpire: () => {
      void handleFinalSubmit('time_expired');
    },
  });

  // Anti-cheat visibility handler
  const handleVisibilityViolation = useCallback(
    async (eventType: 'tab_switch' | 'window_blur', details: string) => {
      if (isSubmittingRef.current) return;
      const times = flushCurrentQuestionTime();
      const nextCount = violationCountRef.current + 1;
      violationCountRef.current = nextCount;
      setViolationCount(nextCount);
      persistLocalSnapshot(true, false);

      const forceFinish = nextCount >= maxWarnings;
      if (forceFinish) {
        isSubmittingRef.current = true;
        setSubmitting(true);
        setWarningOpen(false);
      } else {
        setWarningOpen(true);
      }

      try {
        const res = await logViolation({
          attemptId: attempt.attemptId,
          sessionToken: attempt.sessionToken,
          eventType,
          details,
          answers: answersRef.current,
          questionTimes: times,
          forceFinish,
        });
        if (res.ok && res.finished && res.summary) {
          clearExamSnapshot();
          onFinish(res.summary);
          return;
        }
        if (res.ok && typeof res.violationCount === 'number') {
          violationCountRef.current = res.violationCount;
          setViolationCount(res.violationCount);
          persistLocalSnapshot(false, false);
        }
      } catch {
        if (forceFinish) {
          onFinish({
            attemptId: attempt.attemptId,
            fullName: attempt.fullName,
            className: attempt.className,
            assessmentType: attempt.assessmentType,
            variant: attempt.variant,
            status: 'violation',
            violationReason: eventType,
            startedAt: attempt.startedAt,
            finishedAt: new Date().toISOString(),
            durationSec: Math.round((Date.now() - new Date(attempt.startedAt).getTime()) / 1000),
            showScore: false,
            showAnswers: false,
          });
        }
      }
    },
    [attempt, flushCurrentQuestionTime, maxWarnings, onFinish, persistLocalSnapshot]
  );

  // Unload / Reload beacon flush
  const handleUnloadBeacon = useCallback(() => {
    if (isSubmittingRef.current) return;
    flushCurrentQuestionTime();
    persistLocalSnapshot(true, false);
    sendBeaconEvent('saveAnswers', {
      attemptId: attempt.attemptId,
      sessionToken: attempt.sessionToken,
      answers: answersRef.current,
      questionTimes: timesRef.current,
    });
  }, [attempt, flushCurrentQuestionTime, persistLocalSnapshot]);

  useAntiCheat({
    active: !submitting,
    onVisibilityViolation: handleVisibilityViolation,
    onUnloadBeacon: handleUnloadBeacon,
  });

  // Periodic server heartbeat every 30 seconds (avoids saturating Apps Script under full-class load)
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (isSubmittingRef.current || !navigator.onLine) return;
      try {
        const res = await sendHeartbeat({
          attemptId: attempt.attemptId,
          sessionToken: attempt.sessionToken,
          answers: answersRef.current,
          questionTimes: timesRef.current,
        });
        if (res.ok && res.saved) {
          dirtyRef.current = false;
          setSaveState('saved');
          persistLocalSnapshot(false, false);
        }
        if (res.ok && res.status && res.status !== 'in_progress') {
          isSubmittingRef.current = true;
          clearExamSnapshot();
          onFinish({
            attemptId: attempt.attemptId,
            fullName: attempt.fullName,
            className: attempt.className,
            assessmentType: attempt.assessmentType,
            variant: attempt.variant,
            status: res.status as SubmissionSummary['status'],
            violationReason: res.violationReason || '',
            startedAt: attempt.startedAt,
            finishedAt: new Date().toISOString(),
            durationSec: 0,
            showScore: false,
            showAnswers: false,
          });
        }
      } catch {
        setSaveState(navigator.onLine ? 'error' : 'offline');
      }
    }, 30000);
    return () => window.clearInterval(id);
  }, [attempt, onFinish, persistLocalSnapshot]);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (dirtyRef.current) void syncAnswersToServer();
      else setSaveState('saved');
    };
    const onOffline = () => {
      setIsOnline(false);
      setSaveState('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncAnswersToServer]);

  // Save initial snapshot immediately on mount
  useEffect(() => {
    persistLocalSnapshot(false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigateTo = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    flushCurrentQuestionTime();
    setCurrentIndex(nextIdx);
    indexRef.current = nextIdx;
    persistLocalSnapshot(dirtyRef.current, false);
  };

  const updateAnswer = (questionId: string, val: AnswerValue) => {
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: val };
      answersRef.current = next;
      return next;
    });
    scheduleSave();
  };

  const toggleMultipleOption = (questionId: string, optIdx: number) => {
    const current = Array.isArray(answersRef.current[questionId])
      ? [...(answersRef.current[questionId] as number[])]
      : [];
    const exists = current.indexOf(optIdx);
    if (exists >= 0) current.splice(exists, 1);
    else current.push(optIdx);
    updateAnswer(questionId, current.sort((a, b) => a - b));
  };

  const isAnswered = (q: StudentQuestion) => {
    const val = answers[q.id];
    if (val === undefined || val === null) return false;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'string') return val.trim().length > 0;
    return true;
  };

  const answeredCount = questions.filter(isAnswered).length;
  const unansweredCount = questions.length - answeredCount;

  if (!currentQuestion) return null;

  const promptText = lang === 'kk' ? currentQuestion.promptKk : currentQuestion.promptRu;
  const topicText = lang === 'kk' ? currentQuestion.topicKk : currentQuestion.topicRu;
  const options = lang === 'kk' ? currentQuestion.optionsKk : currentQuestion.optionsRu;
  const placeholder = lang === 'kk' ? currentQuestion.placeholderKk : currentQuestion.placeholderRu;

  return (
    <div className="min-h-dvh bg-[var(--surface-bg)] text-[var(--text-primary)] pb-12">
      {/* Top Sticky Exam Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--surface-border)] bg-[var(--surface-card)]/95 shadow-sm backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-display text-sm font-extrabold sm:text-base">
                {attempt.fullName}
              </span>
              <span className="rounded-lg bg-indigo-500/10 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                {attempt.className}
              </span>
              <span className="rounded-lg bg-purple-500/10 px-2 py-0.5 text-xs font-bold text-purple-700 dark:text-purple-300">
                {attempt.assessmentType === 'TJB' ? t('tjbShort') : t('bjbShort')} · {t('variantLabel')} {attempt.variant}
              </span>
            </div>

            <div className="mt-1 flex items-center gap-3 text-[11px] font-semibold">
              {saveState === 'saved' && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('savedLabel')}
                </span>
              )}
              {saveState === 'saving' && (
                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('savingLabel')}
                </span>
              )}
              {saveState === 'offline' && (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <CloudOff className="h-3.5 w-3.5" />
                  {t('unsavedOfflineLabel')}
                </span>
              )}
              {saveState === 'error' && (
                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {t('saveErrorLabel')}
                </span>
              )}
              {violationCount > 0 && (
                <span className="inline-flex items-center gap-1 text-rose-600">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {violationCount}/{maxWarnings}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-sm font-extrabold tabular-nums sm:text-base ${
                timer.isCritical
                  ? 'animate-pulse border-rose-500 bg-rose-500/15 text-rose-600'
                  : timer.isWarning
                    ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
              }`}
              aria-live="off"
              title={t('timeLeft')}
            >
              <Clock className="h-4 w-4" />
              {timer.formatted}
            </div>
            <ThemeToggle />
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mx-auto max-w-5xl px-4 pb-2.5 sm:px-6">
          <ProgressBar
            value={answeredCount}
            max={questions.length}
            label={`${t('progressLabel')}: ${answeredCount} / ${questions.length} ${t('answeredOf')}`}
          />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 sm:px-6">
        {!isOnline && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm font-medium text-amber-800 dark:text-amber-200">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{t('offlineBanner')}</span>
          </div>
        )}

        {/* Question Navigation Pills */}
        <nav aria-label="Question navigator" className="mb-5 flex flex-wrap gap-2">
          {questions.map((q, idx) => {
            const done = isAnswered(q);
            const active = idx === currentIndex;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => navigateTo(idx)}
                className={`flex h-10 min-w-[40px] items-center justify-center rounded-xl border text-xs font-extrabold transition cursor-pointer ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-500/30'
                    : done
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-indigo-400'
                }`}
                aria-current={active ? 'step' : undefined}
              >
                {idx + 1}
              </button>
            );
          })}
        </nav>

        {/* Active Question Card */}
        <article className="surface-card rounded-3xl p-5 shadow-lg sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-border)] pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-xl bg-indigo-600 px-3 py-1 text-xs font-extrabold text-white">
                {t('questionLabel')} {currentIndex + 1} / {questions.length}
              </span>
              {topicText && (
                <span className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                  {topicText}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`rounded-xl px-2.5 py-1 text-[11px] font-bold ${
                  currentQuestion.manualReview
                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                    : 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300'
                }`}
              >
                {currentQuestion.manualReview ? t('manualReviewBadge') : t('autoCheckBadge')}
              </span>
              <span className="rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                {currentQuestion.points} {t('pointsMeta')}
              </span>
            </div>
          </div>

          <div className="mt-5">
            <h2 className="text-lg font-bold leading-relaxed text-[var(--text-primary)] sm:text-xl select-none">
              {promptText}
            </h2>

            {currentQuestion.codeSnippet && (
              <CodeBlock code={currentQuestion.codeSnippet} label="Python 3" />
            )}

            {/* Answer Controls */}
            <div className="mt-6">
              {currentQuestion.type === 'single' && (
                <fieldset className="space-y-3">
                  <legend className="mb-2 text-xs font-semibold text-[var(--text-muted)]">
                    {t('singleHint')}
                  </legend>
                  {options.map((opt, idx) => {
                    const selected = Number(answers[currentQuestion.id]) === idx && answers[currentQuestion.id] !== undefined && answers[currentQuestion.id] !== '';
                    return (
                      <label
                        key={idx}
                        className={`flex min-h-[54px] cursor-pointer items-center gap-3.5 rounded-2xl border p-4 transition ${
                          selected
                            ? 'border-indigo-600 bg-indigo-500/10 ring-2 ring-indigo-500/25'
                            : 'border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:border-indigo-400/60'
                        }`}
                      >
                        <input
                          type="radio"
                          name={currentQuestion.id}
                          checked={selected}
                          onChange={() => updateAnswer(currentQuestion.id, idx)}
                          className="h-5 w-5 shrink-0 accent-indigo-600"
                        />
                        <span className="text-sm font-medium text-[var(--text-primary)] sm:text-base">
                          <span className="mr-2 font-mono text-xs font-bold text-indigo-600">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          {opt}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}

              {currentQuestion.type === 'multiple' && (
                <fieldset className="space-y-3">
                  <legend className="mb-2 text-xs font-semibold text-[var(--text-muted)]">
                    {t('multipleHint')}
                  </legend>
                  {options.map((opt, idx) => {
                    const arr = Array.isArray(answers[currentQuestion.id])
                      ? (answers[currentQuestion.id] as number[])
                      : [];
                    const selected = arr.includes(idx);
                    return (
                      <label
                        key={idx}
                        className={`flex min-h-[54px] cursor-pointer items-center gap-3.5 rounded-2xl border p-4 transition ${
                          selected
                            ? 'border-indigo-600 bg-indigo-500/10 ring-2 ring-indigo-500/25'
                            : 'border-[var(--surface-border)] bg-[var(--surface-elevated)] hover:border-indigo-400/60'
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                            selected
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-400 bg-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          {selected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                        </span>
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={selected}
                          onChange={() => toggleMultipleOption(currentQuestion.id, idx)}
                        />
                        <span className="text-sm font-medium text-[var(--text-primary)] sm:text-base">
                          {opt}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}

              {(currentQuestion.type === 'short_text' || currentQuestion.type === 'code_output') && (
                <div>
                  <label htmlFor={`input-${currentQuestion.id}`} className="mb-2 block text-xs font-semibold text-[var(--text-muted)]">
                    {currentQuestion.type === 'code_output' ? t('codeOutputHint') : t('shortTextHint')}
                  </label>
                  <input
                    id={`input-${currentQuestion.id}`}
                    type="text"
                    value={String(answers[currentQuestion.id] ?? '')}
                    onChange={(e) => updateAnswer(currentQuestion.id, e.target.value)}
                    placeholder={placeholder || ''}
                    autoComplete="off"
                    className="min-h-[54px] w-full max-w-md rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-4 font-mono text-base font-semibold text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              )}

              {currentQuestion.type === 'open_explanation' && (
                <div>
                  <label htmlFor={`textarea-${currentQuestion.id}`} className="mb-2 block text-xs font-semibold text-[var(--text-muted)]">
                    {t('openHint')}
                  </label>
                  <textarea
                    id={`textarea-${currentQuestion.id}`}
                    rows={6}
                    value={String(answers[currentQuestion.id] ?? '')}
                    onChange={(e) => updateAnswer(currentQuestion.id, e.target.value)}
                    placeholder={placeholder || ''}
                    className="w-full rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm leading-relaxed text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:text-base"
                  />
                </div>
              )}

              {currentQuestion.type === 'code_write' && (
                <div>
                  <label htmlFor={`code-${currentQuestion.id}`} className="mb-2 block text-xs font-semibold text-[var(--text-muted)]">
                    {t('codeWriteHint')}
                  </label>
                  <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#0b1120] shadow-inner">
                    <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2 text-[11px] font-mono font-semibold text-cyan-300">
                      <span>solution.py</span>
                      <span>Python 3</span>
                    </div>
                    <textarea
                      id={`code-${currentQuestion.id}`}
                      rows={9}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      value={String(answers[currentQuestion.id] ?? '')}
                      onChange={(e) => updateAnswer(currentQuestion.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          const target = e.currentTarget;
                          const start = target.selectionStart;
                          const end = target.selectionEnd;
                          const val = target.value;
                          const next = val.slice(0, start) + '    ' + val.slice(end);
                          updateAnswer(currentQuestion.id, next);
                          window.requestAnimationFrame(() => {
                            target.selectionStart = target.selectionEnd = start + 4;
                          });
                        }
                      }}
                      placeholder={placeholder || 'def solve():\n    ...'}
                      className="w-full resize-y bg-transparent p-4 font-mono text-sm leading-relaxed text-slate-100 outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Navigation Buttons */}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--surface-border)] pt-5">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => navigateTo(currentIndex - 1)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-5 text-sm font-bold text-[var(--text-primary)] transition hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              {t('back')}
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => navigateTo(currentIndex + 1)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-indigo-600 px-6 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-700 cursor-pointer"
              >
                {t('next')}
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-6 text-sm font-extrabold text-white shadow-lg shadow-emerald-500/25 transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {t('finishExamBtn')}
              </button>
            )}
          </div>
        </article>

        {/* Always-accessible Finish button on mobile/desktop */}
        {currentIndex < questions.length - 1 && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {t('finishExamBtn')}
            </button>
          </div>
        )}
      </main>

      {/* Confirm Finish Modal */}
      <ModalDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('confirmFinishTitle')}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">{t('confirmFinishDesc')}</p>
          {unansweredCount > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-sm font-bold text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {t('unansweredWarning')} {unansweredCount}
              </span>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="min-h-[44px] rounded-xl border border-[var(--surface-border)] px-4 text-sm font-bold text-[var(--text-secondary)] cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleFinalSubmit('manual')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 text-sm font-extrabold text-white shadow-lg disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? t('submittingExam') : t('confirmSubmit')}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Anti-Cheat 1st Warning Modal */}
      <ModalDialog
        open={warningOpen}
        dismissible={false}
        title={t('tabSwitchWarningTitle')}
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm font-medium leading-relaxed text-rose-800 dark:text-rose-200">
            <div className="mb-1.5 font-mono text-xs font-extrabold uppercase">
              {violationCount} / {maxWarnings}
            </div>
            {t('tabSwitchWarningDesc')}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setWarningOpen(false)}
              className="min-h-[48px] rounded-xl bg-rose-600 px-6 text-sm font-extrabold text-white shadow-lg hover:bg-rose-700 cursor-pointer"
              autoFocus
            >
              {t('understandBtn')}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
