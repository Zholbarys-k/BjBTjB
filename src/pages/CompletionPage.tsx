import { motion } from 'framer-motion';
import { CheckCircle2, Clock, Home, Lock, ShieldAlert, Trophy } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { useLanguage } from '../hooks/useLanguage';
import { formatDuration } from '../services/exportUtils';
import type { SubmissionSummary } from '../types';

interface CompletionPageProps {
  summary: SubmissionSummary;
  onGoHome: () => void;
}

export function CompletionPage({ summary, onGoHome }: CompletionPageProps) {
  const { lang, t } = useLanguage();
  const isViolation = summary.status === 'violation';
  const isPending = summary.status === 'pending_review';
  const isAuto = summary.status === 'auto_submitted';

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="surface-card overflow-hidden rounded-3xl shadow-2xl"
      >
        <div
          className={`px-6 py-8 text-center text-white sm:px-10 ${
            isViolation
              ? 'bg-gradient-to-br from-rose-600 via-red-600 to-orange-600'
              : isAuto
                ? 'bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600'
                : 'bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-600'
          }`}
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-md">
            {isViolation ? (
              <ShieldAlert className="h-9 w-9 text-white" />
            ) : isAuto ? (
              <Clock className="h-9 w-9 text-white" />
            ) : (
              <CheckCircle2 className="h-9 w-9 text-white" />
            )}
          </div>

          <h1 className="mt-4 font-display text-2xl font-extrabold sm:text-3xl">
            {isViolation
              ? t('completeViolationTitle')
              : isAuto
                ? t('completeAutoTitle')
                : t('completeTitle')}
          </h1>
          <p className="mt-1.5 text-sm font-medium text-white/90 sm:text-base">
            {isViolation ? t('completeViolationSubtitle') : t('completeSubtitle')}
          </p>
        </div>

        <div className="space-y-6 p-6 sm:p-8">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4">
              <div className="text-xs font-semibold text-[var(--text-muted)]">{t('colName')}</div>
              <div className="mt-1 text-base font-extrabold">{summary.fullName}</div>
              <div className="text-xs text-[var(--text-secondary)]">
                {summary.className} · {summary.assessmentType === 'TJB' ? t('tjbShort') : t('bjbShort')} · {t('variantLabel')} {summary.variant}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4">
              <div className="text-xs font-semibold text-[var(--text-muted)]">{t('summaryStatus')}</div>
              <div className="mt-2">
                <StatusBadge status={summary.status} />
              </div>
              <div className="mt-2 font-mono text-[11px] text-[var(--text-muted)]">
                ID: {summary.attemptId}
              </div>
            </div>
          </div>

          {summary.showScore && typeof summary.totalScore === 'number' && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4 text-center">
                <Trophy className="mx-auto h-5 w-5 text-indigo-600" />
                <div className="mt-1 font-display text-2xl font-extrabold text-indigo-700 dark:text-indigo-300">
                  {summary.totalScore}/{summary.maxScore}
                </div>
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryScore')}</div>
              </div>
              <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-center">
                <div className="mt-1 font-display text-2xl font-extrabold">{summary.percentage}%</div>
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryPercent')}</div>
              </div>
              <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-center">
                <div className="mt-1 font-display text-2xl font-extrabold">{summary.grade || '—'}</div>
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryGrade')}</div>
              </div>
              <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-center">
                <div className="mt-1 font-mono text-2xl font-extrabold">
                  {formatDuration(summary.durationSec)}
                </div>
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryTime')}</div>
              </div>
            </div>
          )}

          {isPending && (
            <div className="rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4 text-sm font-medium text-violet-800 dark:text-violet-200">
              {t('completePendingNote')}
            </div>
          )}

          {!summary.showAnswers && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-xs font-medium text-[var(--text-secondary)] sm:text-sm">
              <Lock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <span>{t('answersHiddenNote')}</span>
            </div>
          )}

          {summary.showAnswers && summary.review && summary.review.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-extrabold">{t('reviewSectionTitle')}</h2>
              {summary.review.map((item, idx) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold">
                      {idx + 1}. {lang === 'kk' ? item.promptKk : item.promptRu}
                    </p>
                    <span className="shrink-0 rounded-lg bg-indigo-500/15 px-2 py-0.5 text-xs font-bold text-indigo-700">
                      {item.earned ?? '—'} / {item.points}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    <strong>{t('yourAnswer')}:</strong>{' '}
                    {item.studentAnswer !== undefined && item.studentAnswer !== ''
                      ? Array.isArray(item.studentAnswer)
                        ? item.studentAnswer.join(', ')
                        : String(item.studentAnswer)
                      : t('noAnswer')}
                  </p>
                  {!item.manualReview && (
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                      <strong>{t('correctAnswer')}:</strong>{' '}
                      {Array.isArray(item.correctAnswer)
                        ? item.correctAnswer.join(', ')
                        : String(item.correctAnswer)}
                    </p>
                  )}
                  {(item.explanationKk || item.explanationRu) && (
                    <p className="mt-1 text-xs italic text-[var(--text-muted)]">
                      {lang === 'kk' ? item.explanationKk : item.explanationRu}
                    </p>
                  )}
                </div>
              ))}
            </section>
          )}

          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-6 text-sm font-extrabold text-white shadow-lg cursor-pointer"
            >
              <Home className="h-4 w-4" />
              {t('backHome')}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
