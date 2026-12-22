import { useMemo, useState } from 'react';
import { Award, BookOpen, Eye, GraduationCap, LogOut, Trophy } from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';
import { StatusBadge } from '../components/StatusBadge';
import { useLanguage } from '../hooks/useLanguage';
import { formatDateTime, formatDuration } from '../services/exportUtils';
import type { StudentPortalAttempt, StudentPortalData } from '../types';

interface StudentPortalPageProps {
  data: StudentPortalData;
  onLogout: () => void;
}

export function StudentPortalPage({ data, onLogout }: StudentPortalPageProps) {
  const { lang, t } = useLanguage();
  const [tab, setTab] = useState<'works' | 'ranking'>('works');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [selectedAttempt, setSelectedAttempt] = useState<StudentPortalAttempt | null>(null);

  const filteredRankings = useMemo(() => {
    return data.rankings.filter((r) => {
      if (subjectFilter !== 'ALL' && r.subjectId !== subjectFilter) return false;
      return true;
    });
  }, [data.rankings, subjectFilter]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Top Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
              {data.student.fullName}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-3 py-1 text-xs font-extrabold text-cyan-700 dark:text-cyan-300">
              <GraduationCap className="h-3.5 w-3.5" />
              {data.student.className}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{t('studentPortalTitle')}</p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t('adminLogoutBtn')}
        </button>
      </div>

      {/* KPI Summary Cards */}
      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="surface-card rounded-2xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
            <BookOpen className="h-4 w-4 text-indigo-500" />
            {t('statWorksCount')}
          </div>
          <div className="mt-1.5 font-display text-3xl font-extrabold text-indigo-600">
            {data.myStats.totalWorks}
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
            <Trophy className="h-4 w-4 text-cyan-500" />
            {t('statAvgScore')}
          </div>
          <div className="mt-1.5 font-display text-3xl font-extrabold text-cyan-600">
            {data.myStats.avgPercentage}%
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
            <Award className="h-4 w-4 text-emerald-500" />
            {t('statQualityScore')}
          </div>
          <div className="mt-1.5 font-display text-3xl font-extrabold text-emerald-600">
            {data.myStats.qualityPercentage}%
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap gap-2 border-b border-[var(--surface-border)] pb-3">
        <button
          type="button"
          onClick={() => setTab('works')}
          className={`min-h-[42px] rounded-xl px-4 text-xs font-extrabold transition sm:text-sm cursor-pointer ${
            tab === 'works'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-indigo-400'
          }`}
        >
          {t('myWorksTab')} ({data.myAttempts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('ranking')}
          className={`min-h-[42px] rounded-xl px-4 text-xs font-extrabold transition sm:text-sm cursor-pointer ${
            tab === 'ranking'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-indigo-400'
          }`}
        >
          {t('subjectRankingTab')}
        </button>
      </div>

      {/* TAB 1: MY WORKS */}
      {tab === 'works' && (
        data.myAttempts.length === 0 ? (
          <div className="surface-card rounded-2xl p-10 text-center text-sm font-medium text-[var(--text-muted)]">
            {t('noMyWorks')}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.myAttempts.map((a) => (
              <div key={a.attemptId} className="surface-card rounded-2xl p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-lg bg-indigo-500/10 px-2.5 py-0.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      {a.subject} · {a.assessmentType} ({t('variantLabel')} {a.variant})
                    </span>
                    <div className="mt-2 font-mono text-xs text-[var(--text-muted)]">
                      {formatDateTime(a.finishedAt || a.startedAt, lang)} · {formatDuration(a.durationSec)}
                    </div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-center">
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryScore')}</div>
                    <div className="font-mono text-base font-extrabold text-indigo-600">
                      {a.totalScore}/{a.maxScore}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryPercent')}</div>
                    <div className="font-mono text-base font-extrabold">{a.percentage}%</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t('summaryGrade')}</div>
                    <div className="font-mono text-base font-extrabold text-emerald-600">
                      {a.grade || '—'}
                    </div>
                  </div>
                </div>

                {a.teacherComment && (
                  <div className="mt-3 rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs">
                    <strong>{t('teacherCommentLabel')}:</strong> {a.teacherComment}
                  </div>
                )}

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedAttempt(a)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {t('viewTasksBtn')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* TAB 2: SUBJECT RANKING */}
      {tab === 'ranking' && (
        <div className="space-y-4">
          <div className="surface-card flex flex-wrap items-center gap-2.5 rounded-2xl p-3.5">
            <span className="text-xs font-bold text-[var(--text-muted)]">{t('filterSubject')}:</span>
            <button
              type="button"
              onClick={() => setSubjectFilter('ALL')}
              className={`min-h-[36px] rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                subjectFilter === 'ALL'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-[var(--surface-border)] bg-[var(--surface-elevated)]'
              }`}
            >
              {t('filterAll')}
            </button>
            {data.subjects.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSubjectFilter(sub.id)}
                className={`min-h-[36px] rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                  subjectFilter === sub.id
                    ? 'bg-indigo-600 text-white'
                    : 'border border-[var(--surface-border)] bg-[var(--surface-elevated)]'
                }`}
              >
                {lang === 'kk' ? sub.nameKk : sub.nameRu}
              </button>
            ))}
          </div>

          {filteredRankings.length === 0 ? (
            <div className="surface-card rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
              {t('emptyResults')}
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label={t('subjectRankingTab')} className="responsive-table-wrapper">
              <table className="responsive-table">
                <thead>
                  <tr>
                    <th>{t('colNo')}</th>
                    <th>{t('colName')}</th>
                    <th>{t('colClass')}</th>
                    <th>{t('colSubject')}</th>
                    <th>{t('colType')}</th>
                    <th>{t('colScore')}</th>
                    <th>{t('colPercent')}</th>
                    <th>{t('summaryGrade')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRankings.map((r, idx) => (
                    <tr
                      key={`${r.fullName}-${r.subjectId}-${r.assessmentType}-${idx}`}
                      className={r.isMe ? 'bg-indigo-500/10 font-bold' : ''}
                    >
                      <td data-label={t('colNo')} className="font-mono text-xs font-bold">
                        {idx + 1}
                      </td>
                      <th data-label={t('colName')}>
                        {r.fullName}
                        {r.isMe && (
                          <span className="ml-2 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            ★
                          </span>
                        )}
                      </th>
                      <td data-label={t('colClass')}>{r.className}</td>
                      <td data-label={t('colSubject')} className="text-xs">{r.subject}</td>
                      <td data-label={t('colType')} className="text-xs font-bold">{r.assessmentType}</td>
                      <td data-label={t('colScore')} className="font-mono font-bold">
                        {r.totalScore}/{r.maxScore}
                      </td>
                      <td data-label={t('colPercent')} className="font-mono font-bold">
                        {r.percentage}%
                      </td>
                      <td data-label={t('summaryGrade')} className="font-mono font-extrabold text-emerald-600">
                        {r.grade || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Task Review Modal for Student */}
      <ModalDialog
        open={Boolean(selectedAttempt)}
        onClose={() => setSelectedAttempt(null)}
        title={
          selectedAttempt
            ? `${selectedAttempt.subject} · ${selectedAttempt.assessmentType} (${t('variantLabel')} ${selectedAttempt.variant})`
            : ''
        }
        wide
      >
        {selectedAttempt && (
          <div className="space-y-3">
            {selectedAttempt.tasks.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold">
                    {idx + 1}. {lang === 'kk' ? item.promptKk : item.promptRu}
                  </p>
                  <span className="shrink-0 rounded-lg bg-indigo-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-700">
                    {item.earned ?? '—'} / {item.points}
                  </span>
                </div>
                <p className="mt-2 font-mono text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
                  <strong>{t('yourAnswer')}: </strong>
                  {item.studentAnswer !== undefined && item.studentAnswer !== ''
                    ? Array.isArray(item.studentAnswer)
                      ? item.studentAnswer.join(', ')
                      : String(item.studentAnswer)
                    : t('noAnswer')}
                </p>
                {data.showAnswers && !item.manualReview && item.correctAnswer !== undefined && (
                  <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                    <strong>{t('correctAnswer')}:</strong>{' '}
                    {Array.isArray(item.correctAnswer)
                      ? item.correctAnswer.join(', ')
                      : String(item.correctAnswer)}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
