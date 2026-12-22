import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Settings2,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { CodeBlock } from '../components/CodeBlock';
import { ModalDialog } from '../components/ModalDialog';
import { StatusBadge } from '../components/StatusBadge';
import { useLanguage } from '../hooks/useLanguage';
import {
  adminDeleteAttempt,
  adminDeleteQuestion,
  adminGetDashboard,
  adminGradeAttempt,
  adminLogout,
  adminResetQuestions,
  adminSaveQuestion,
  adminUnlockAttempt,
  adminUpdateSettings,
} from '../services/api';
import {
  exportAttemptsToCsv,
  exportAttemptsToExcel,
  formatDateTime,
  formatDuration,
} from '../services/exportUtils';
import { setAdminToken } from '../services/storage';
import type {
  AdminAttempt,
  AdminQuestion,
  AdminStats,
  AntiCheatLog,
  PublicConfig,
  QuestionType,
} from '../types';

type Tab = 'results' | 'logs' | 'blocked' | 'questions' | 'settings';

interface AdminDashboardPageProps {
  adminToken: string;
  onLogout: () => void;
  onConfigUpdated: () => void;
  onOpenApiSetup: () => void;
}

export function AdminDashboardPage({
  adminToken,
  onLogout,
  onConfigUpdated,
  onOpenApiSetup,
}: AdminDashboardPageProps) {
  const { lang, t } = useLanguage();
  const tableCaptionId = useId();

  const [tab, setTab] = useState<Tab>('results');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [attempts, setAttempts] = useState<AdminAttempt[]>([]);
  const [logs, setLogs] = useState<AntiCheatLog[]>([]);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [settings, setSettings] = useState<PublicConfig | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterVariant, setFilterVariant] = useState<string>('ALL');
  const [filterClass, setFilterClass] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('score_desc');

  // Review modal state
  const [selectedAttempt, setSelectedAttempt] = useState<AdminAttempt | null>(null);
  const [manualScoresDraft, setManualScoresDraft] = useState<Record<string, string>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState({
    bjbOpen: true,
    tjbOpen: true,
    bjbDurationMin: '40',
    tjbDurationMin: '40',
    showScoreToStudent: true,
    showAnswersToStudent: false,
    grade5Min: '87',
    grade4Min: '67',
    grade3Min: '40',
    newTjbAccessCode: '',
    newBjbAccessCode: '',
    disableBjbCode: false,
    newAdminCode: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Question editor modal state
  const [editingQuestion, setEditingQuestion] = useState<AdminQuestion | null>(null);
  const [qOptionsKkText, setQOptionsKkText] = useState('');
  const [qOptionsRuText, setQOptionsRuText] = useState('');
  const [qCorrectText, setQCorrectText] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [qFilterType, setQFilterType] = useState<string>('TJB');
  const [qFilterVariant, setQFilterVariant] = useState<string>('I');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2800);
  };

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');

      try {
        const res = await adminGetDashboard(adminToken);
        if (!res.ok) {
          setError(t('connectionFail'));
          return;
        }
        setAttempts(res.attempts || []);
        setLogs(res.logs || []);
        setQuestions(res.questions || []);
        setStats(res.stats || null);
        if (res.settings) {
          setSettings(res.settings);
          setSettingsForm((prev) => ({
            ...prev,
            bjbOpen: res.settings.bjbOpen,
            tjbOpen: res.settings.tjbOpen,
            bjbDurationMin: String(res.settings.bjbDurationMin),
            tjbDurationMin: String(res.settings.tjbDurationMin),
            showScoreToStudent: res.settings.showScoreToStudent,
            showAnswersToStudent: res.settings.showAnswersToStudent,
            grade5Min: String(res.settings.grade5Min),
            grade4Min: String(res.settings.grade4Min),
            grade3Min: String(res.settings.grade3Min),
          }));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNAUTHORIZED') || msg.includes('SESSION_EXPIRED')) {
          setAdminToken('');
          onLogout();
          return;
        }
        setError(t('connectionFail'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminToken, onLogout, t]
  );

  useEffect(() => {
    void fetchDashboard(false);
  }, [fetchDashboard]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void fetchDashboard(true);
    }, 20000);
    return () => window.clearInterval(id);
  }, [autoRefresh, fetchDashboard]);

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    attempts.forEach((a) => {
      if (a.className) set.add(a.className);
    });
    return Array.from(set).sort();
  }, [attempts]);

  const filteredAttempts = useMemo(() => {
    const list = attempts.filter((a) => {
      if (filterType !== 'ALL' && a.assessmentType !== filterType) return false;
      if (filterVariant !== 'ALL' && a.variant !== filterVariant) return false;
      if (filterClass !== 'ALL' && a.className !== filterClass) return false;
      if (filterStatus !== 'ALL' && a.status !== filterStatus) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !a.fullName.toLowerCase().includes(q) &&
          !a.className.toLowerCase().includes(q) &&
          !a.attemptId.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'score_asc':
          return a.totalScore - b.totalScore;
        case 'time_asc':
          return a.durationSec - b.durationSec;
        case 'class':
          return a.className.localeCompare(b.className) || b.totalScore - a.totalScore;
        case 'variant':
          return a.variant.localeCompare(b.variant) || b.totalScore - a.totalScore;
        case 'score_desc':
        default:
          return b.totalScore - a.totalScore || a.durationSec - b.durationSec;
      }
    });
  }, [attempts, filterClass, filterStatus, filterType, filterVariant, search, sortBy]);

  const blockedAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'violation' || a.violationCount > 0),
    [attempts]
  );

  const openAttemptReview = (attempt: AdminAttempt) => {
    setSelectedAttempt(attempt);
    const draft: Record<string, string> = {};
    Object.keys(attempt.manualScores || {}).forEach((k) => {
      draft[k] = String(attempt.manualScores[k]);
    });
    setManualScoresDraft(draft);
    setCommentDraft(attempt.teacherComment || '');
  };

  const selectedAttemptQuestions = useMemo(() => {
    if (!selectedAttempt) return [];
    return questions
      .filter(
        (q) =>
          q.assessmentType === selectedAttempt.assessmentType &&
          q.variant === selectedAttempt.variant
      )
      .sort((a, b) => a.order - b.order);
  }, [questions, selectedAttempt]);

  const handleSaveGrade = async () => {
    if (!selectedAttempt) return;
    setSavingGrade(true);
    try {
      const parsed: Record<string, number> = {};
      Object.keys(manualScoresDraft).forEach((k) => {
        const val = manualScoresDraft[k];
        if (val !== '' && !Number.isNaN(Number(val))) {
          parsed[k] = Number(val);
        }
      });
      const res = await adminGradeAttempt({
        adminToken,
        attemptId: selectedAttempt.attemptId,
        manualScores: parsed,
        teacherComment: commentDraft,
      });
      if (res.ok) {
        showToast(t('gradeSaved'));
        setSelectedAttempt(null);
        await fetchDashboard(true);
      } else {
        setError(res.message || t('connectionFail'));
      }
    } catch {
      setError(t('connectionFail'));
    } finally {
      setSavingGrade(false);
    }
  };

  const handleUnlock = async (attemptId: string) => {
    if (!window.confirm(t('unlockConfirm'))) return;
    try {
      const res = await adminUnlockAttempt(adminToken, attemptId);
      if (res.ok) {
        showToast(t('unlockStudent'));
        if (selectedAttempt?.attemptId === attemptId) setSelectedAttempt(null);
        await fetchDashboard(true);
      }
    } catch {
      setError(t('connectionFail'));
    }
  };

  const handleDelete = async (attemptId: string) => {
    if (!window.confirm(t('deleteConfirm'))) return;
    try {
      const res = await adminDeleteAttempt(adminToken, attemptId);
      if (res.ok) {
        if (selectedAttempt?.attemptId === attemptId) setSelectedAttempt(null);
        await fetchDashboard(true);
      }
    } catch {
      setError(t('connectionFail'));
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const payload: Record<string, unknown> = {
        bjbOpen: settingsForm.bjbOpen ? 'true' : 'false',
        tjbOpen: settingsForm.tjbOpen ? 'true' : 'false',
        bjbDurationMin: Math.max(5, Number(settingsForm.bjbDurationMin) || 25),
        tjbDurationMin: Math.max(5, Number(settingsForm.tjbDurationMin) || 40),
        showScoreToStudent: settingsForm.showScoreToStudent ? 'true' : 'false',
        showAnswersToStudent: settingsForm.showAnswersToStudent ? 'true' : 'false',
        grade5Min: Math.min(100, Math.max(1, Number(settingsForm.grade5Min) || 85)),
        grade4Min: Math.min(100, Math.max(1, Number(settingsForm.grade4Min) || 65)),
        grade3Min: Math.min(100, Math.max(1, Number(settingsForm.grade3Min) || 40)),
      };
      if (settingsForm.newTjbAccessCode.trim()) payload.newTjbAccessCode = settingsForm.newTjbAccessCode.trim();
      if (settingsForm.newBjbAccessCode.trim()) payload.newBjbAccessCode = settingsForm.newBjbAccessCode.trim();
      if (settingsForm.disableBjbCode) payload.disableBjbCode = true;
      if (settingsForm.newAdminCode.trim()) payload.newAdminCode = settingsForm.newAdminCode.trim();

      const res = await adminUpdateSettings(adminToken, payload);
      if (res.ok) {
        showToast(t('settingsSaved'));
        setSettingsForm((prev) => ({
          ...prev,
          newTjbAccessCode: '',
          newBjbAccessCode: '',
          disableBjbCode: false,
          newAdminCode: '',
        }));
        onConfigUpdated();
        await fetchDashboard(true);
      } else {
        setError(res.message || t('connectionFail'));
      }
    } catch {
      setError(t('connectionFail'));
    } finally {
      setSavingSettings(false);
    }
  };

  const openEditQuestion = (q: AdminQuestion) => {
    setEditingQuestion({ ...q });
    setQOptionsKkText((q.optionsKk || []).join('\n'));
    setQOptionsRuText((q.optionsRu || []).join('\n'));
    setQCorrectText(
      Array.isArray(q.correctAnswer)
        ? q.correctAnswer.join(', ')
        : String(q.correctAnswer ?? '')
    );
  };

  const openNewQuestion = () => {
    const type = (qFilterType === 'BJB' ? 'BJB' : 'TJB') as 'BJB' | 'TJB';
    const variant = (qFilterVariant === 'II' ? 'II' : 'I') as 'I' | 'II';
    const existingCount = questions.filter(
      (q) => q.assessmentType === type && q.variant === variant
    ).length;
    openEditQuestion({
      id: `${type}-${variant}-Q${Date.now().toString().slice(-4)}`,
      assessmentType: type,
      variant,
      order: existingCount + 1,
      type: 'single',
      topicKk: '',
      topicRu: '',
      promptKk: '',
      promptRu: '',
      codeSnippet: '',
      optionsKk: ['1-нұсқа', '2-нұсқа', '3-нұсқа', '4-нұсқа'],
      optionsRu: ['Вариант 1', 'Вариант 2', 'Вариант 3', 'Вариант 4'],
      correctAnswer: 0,
      points: 2,
      manualReview: false,
      explanationKk: '',
      explanationRu: '',
    });
  };

  const handleSaveQuestion = async () => {
    if (!editingQuestion) return;
    setSavingQuestion(true);
    try {
      const optionsKk = qOptionsKkText.split('\n').map((s) => s.trim()).filter(Boolean);
      const optionsRu = qOptionsRuText.split('\n').map((s) => s.trim()).filter(Boolean);
      let correctAnswer: AdminQuestion['correctAnswer'] = qCorrectText.trim();
      if (editingQuestion.type === 'single') {
        correctAnswer = Number(qCorrectText.trim()) || 0;
      } else if (editingQuestion.type === 'multiple') {
        correctAnswer = qCorrectText
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => !Number.isNaN(n));
      } else if (editingQuestion.type === 'short_text' || editingQuestion.type === 'code_output') {
        correctAnswer = qCorrectText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }

      const isManual =
        editingQuestion.type === 'open_explanation' || editingQuestion.type === 'code_write';

      const res = await adminSaveQuestion(adminToken, {
        ...editingQuestion,
        optionsKk,
        optionsRu,
        correctAnswer,
        manualReview: isManual,
      });
      if (res.ok && res.questions) {
        setQuestions(res.questions);
        setEditingQuestion(null);
        showToast(t('questionSaved'));
        onConfigUpdated();
      }
    } catch {
      setError(t('connectionFail'));
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    if (!window.confirm(t('deleteConfirm'))) return;
    try {
      const res = await adminDeleteQuestion(adminToken, id);
      if (res.ok && res.questions) {
        setQuestions(res.questions);
        onConfigUpdated();
      }
    } catch {
      setError(t('connectionFail'));
    }
  };

  const handleResetQuestions = async () => {
    if (!window.confirm(t('resetQuestionsConfirm'))) return;
    try {
      const res = await adminResetQuestions(adminToken);
      if (res.ok && res.questions) {
        setQuestions(res.questions);
        showToast(t('settingsSaved'));
        onConfigUpdated();
      }
    } catch {
      setError(t('connectionFail'));
    }
  };

  const handleLogoutClick = async () => {
    try {
      await adminLogout(adminToken);
    } catch {
      // Ignore logout network errors
    }
    setAdminToken('');
    onLogout();
  };

  const visibleQuestions = useMemo(
    () =>
      questions
        .filter((q) => q.assessmentType === qFilterType && q.variant === qFilterVariant)
        .sort((a, b) => a.order - b.order),
    [questions, qFilterType, qFilterVariant]
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Top Toolbar */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
            {t('teacherLoginBtn')} — БЖБ / ТЖБ
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Google Sheets Live Sync · {settings?.platformTitle || 'БЖБ / ТЖБ ONLINE'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 text-xs font-semibold">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-indigo-600"
            />
            {t('adminAutoRefresh')}
          </label>
          <button
            type="button"
            onClick={() => void fetchDashboard(true)}
            disabled={refreshing}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 text-xs font-bold hover:border-indigo-400 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {t('adminRefreshBtn')}
          </button>
          <button
            type="button"
            onClick={handleLogoutClick}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t('adminLogoutBtn')}
          </button>
          <button
            type="button"
            onClick={onOpenApiSetup}
            title={t('apiConfigBtn')}
            aria-label={t('apiConfigBtn')}
            className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-muted)] transition hover:border-indigo-400 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {toast && (
        <div role="status" className="no-print mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}

      {error && (
        <div role="alert" className="no-print mb-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      {stats && (
        <section className="no-print mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: t('adminStatTotal'), val: stats.totalAttempts, tone: 'text-indigo-600' },
            { label: t('adminStatCompleted'), val: stats.completed, tone: 'text-emerald-600' },
            { label: t('adminStatPending'), val: stats.pendingReview, tone: 'text-violet-600' },
            { label: t('adminStatViolations'), val: stats.violations, tone: 'text-rose-600' },
            { label: t('adminStatAvg'), val: `${stats.avgPercentage}%`, tone: 'text-sky-600' },
          ].map((k) => (
            <div key={k.label} className="surface-card rounded-2xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">{k.label}</div>
              <div className={`mt-1 font-display text-2xl font-extrabold ${k.tone}`}>{k.val}</div>
            </div>
          ))}
        </section>
      )}

      {/* Tabs */}
      <div className="no-print mb-5 flex flex-wrap gap-2 border-b border-[var(--surface-border)] pb-3">
        {(
          [
            { id: 'results', label: t('adminTabResults') },
            { id: 'logs', label: t('adminTabLogs') },
            { id: 'blocked', label: `${t('adminTabBlocked')} (${blockedAttempts.length})` },
            { id: 'questions', label: t('adminTabQuestions') },
            { id: 'settings', label: t('adminTabSettings') },
          ] as Array<{ id: Tab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[42px] rounded-xl px-4 text-xs font-extrabold transition sm:text-sm cursor-pointer ${
              tab === item.id
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
                : 'border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-indigo-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex min-h-[260px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        </div>
      ) : (
        <>
          {/* TAB 1: RESULTS & RANKING */}
          {tab === 'results' && (
            <div className="space-y-4">
              <div className="no-print surface-card flex flex-wrap items-center gap-2.5 rounded-2xl p-3.5">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="min-h-[40px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] pl-9 pr-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <select
                  aria-label={t('filterAssessment')}
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold"
                >
                  <option value="ALL">{t('filterAssessment')}: {t('filterAll')}</option>
                  <option value="BJB">{t('bjbShort')}</option>
                  <option value="TJB">{t('tjbShort')}</option>
                </select>

                <select
                  aria-label={t('filterVariant')}
                  value={filterVariant}
                  onChange={(e) => setFilterVariant(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold"
                >
                  <option value="ALL">{t('filterVariant')}: {t('filterAll')}</option>
                  <option value="I">I</option>
                  <option value="II">II</option>
                </select>

                <select
                  aria-label={t('filterClass')}
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold"
                >
                  <option value="ALL">{t('filterClass')}: {t('filterAll')}</option>
                  {classOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>

                <select
                  aria-label={t('filterStatus')}
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold"
                >
                  <option value="ALL">{t('filterStatus')}: {t('filterAll')}</option>
                  <option value="completed">{t('status_completed')}</option>
                  <option value="pending_review">{t('status_pending_review')}</option>
                  <option value="auto_submitted">{t('status_auto_submitted')}</option>
                  <option value="violation">{t('status_violation')}</option>
                  <option value="in_progress">{t('status_in_progress')}</option>
                </select>

                <select
                  aria-label={t('sortBy')}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold"
                >
                  <option value="score_desc">{t('sortScoreDesc')}</option>
                  <option value="score_asc">{t('sortScoreAsc')}</option>
                  <option value="time_asc">{t('sortTimeAsc')}</option>
                  <option value="class">{t('sortClass')}</option>
                  <option value="variant">{t('sortVariant')}</option>
                </select>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={filteredAttempts.length === 0}
                    onClick={() => exportAttemptsToCsv(filteredAttempts, lang)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-bold hover:border-indigo-400 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    disabled={filteredAttempts.length === 0}
                    onClick={() => exportAttemptsToExcel(filteredAttempts, lang)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-40 dark:text-emerald-300 cursor-pointer"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-bold hover:border-indigo-400 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {t('printRanking')}
                  </button>
                </div>
              </div>

              {filteredAttempts.length === 0 ? (
                <div className="surface-card rounded-2xl p-10 text-center text-sm font-medium text-[var(--text-muted)]">
                  {t('emptyResults')}
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={tableCaptionId}
                  className="responsive-table-wrapper"
                >
                  <table className="responsive-table">
                    <caption id={tableCaptionId} className="sr-only">
                      {t('adminTabResults')}
                    </caption>
                    <thead>
                      <tr>
                        <th>{t('colNo')}</th>
                        <th>{t('colName')}</th>
                        <th>{t('colClass')}</th>
                        <th>{t('colType')}</th>
                        <th>{t('colVariant')}</th>
                        <th>{t('colScore')}</th>
                        <th>{t('colPercent')}</th>
                        <th>{t('colTime')}</th>
                        <th>{t('colStatus')}</th>
                        <th className="no-print">{t('colActions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAttempts.map((a, idx) => (
                        <tr key={a.attemptId}>
                          <td data-label={t('colNo')} className="font-mono text-xs font-bold">
                            {idx + 1}
                          </td>
                          <th data-label={t('colName')} className="font-bold">
                            <div>{a.fullName}</div>
                            <div className="font-mono text-[10px] font-normal text-[var(--text-muted)]">
                              {a.attemptId}
                            </div>
                          </th>
                          <td data-label={t('colClass')}>{a.className}</td>
                          <td data-label={t('colType')}>
                            <span className="rounded-lg bg-indigo-500/10 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                              {a.assessmentType}
                            </span>
                          </td>
                          <td data-label={t('colVariant')} className="font-mono font-bold">
                            {a.variant}
                          </td>
                          <td data-label={t('colScore')} className="font-mono font-extrabold">
                            {a.totalScore}/{a.maxScore}
                          </td>
                          <td data-label={t('colPercent')} className="font-mono font-bold">
                            {a.percentage}%
                          </td>
                          <td data-label={t('colTime')} className="font-mono text-xs">
                            {formatDuration(a.durationSec)}
                          </td>
                          <td data-label={t('colStatus')}>
                            <StatusBadge status={a.status} />
                          </td>
                          <td data-label={t('colActions')} className="no-print">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openAttemptReview(a)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                {t('openReview')}
                              </button>
                              <button
                                type="button"
                                title={t('unlockStudent')}
                                onClick={() => void handleUnlock(a.attemptId)}
                                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 cursor-pointer"
                              >
                                <Unlock className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ANTI-CHEAT LOGS */}
          {tab === 'logs' && (
            logs.length === 0 ? (
              <div className="surface-card rounded-2xl p-10 text-center text-sm font-medium text-[var(--text-muted)]">
                {t('emptyLogs')}
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label={t('adminTabLogs')} className="responsive-table-wrapper">
                <table className="responsive-table">
                  <thead>
                    <tr>
                      <th>Уақыт / Время</th>
                      <th>{t('colName')}</th>
                      <th>{t('colClass')}</th>
                      <th>Event</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l) => (
                      <tr key={l.logId}>
                        <td data-label="Time" className="whitespace-nowrap font-mono text-xs">
                          {formatDateTime(l.timestamp, lang)}
                        </td>
                        <th data-label={t('colName')} className="text-xs font-bold">
                          {l.fullName || '—'}
                        </th>
                        <td data-label={t('colClass')} className="text-xs">{l.className || '—'}</td>
                        <td data-label="Event">
                          <span className={`inline-flex rounded-lg px-2 py-0.5 font-mono text-xs font-bold ${
                            l.eventType.includes('violation') || l.eventType.includes('tab_switch') || l.eventType.includes('lockout') || l.eventType.includes('reopen')
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-slate-500/10 text-[var(--text-secondary)]'
                          }`}>
                            {l.eventType}
                          </span>
                        </td>
                        <td data-label="Details" className="text-xs text-[var(--text-secondary)]">
                          {l.details}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {/* TAB 3: BLOCKED STUDENTS */}
          {tab === 'blocked' && (
            blockedAttempts.length === 0 ? (
              <div className="surface-card rounded-2xl p-10 text-center text-sm font-medium text-[var(--text-muted)]">
                {t('emptyLogs')}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {blockedAttempts.map((a) => (
                  <div key={a.attemptId} className="surface-card rounded-2xl p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-[var(--text-primary)]">{a.fullName}</h3>
                        <p className="text-xs text-[var(--text-muted)]">
                          {a.className} · {a.assessmentType} · {t('variantLabel')} {a.variant}
                        </p>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>
                        {a.violationReason || 'violation'} ({a.violationCount})
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openAttemptReview(a)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-bold text-white cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {t('openReview')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUnlock(a.attemptId)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        {t('unlockStudent')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* TAB 4: QUESTIONS EDITOR */}
          {tab === 'questions' && (
            <div className="space-y-4">
              <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={qFilterType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setQFilterType(val);
                      if (val === 'BJB') setQFilterVariant('I');
                    }}
                    className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-bold"
                  >
                    <option value="BJB">{t('bjbShort')}</option>
                    <option value="TJB">{t('tjbShort')}</option>
                  </select>
                  {qFilterType === 'TJB' && (
                    <select
                      value={qFilterVariant}
                      onChange={(e) => setQFilterVariant(e.target.value)}
                      className="min-h-[40px] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-bold"
                    >
                      <option value="I">{t('variantLabel')} I</option>
                      <option value="II">{t('variantLabel')} II</option>
                    </select>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={openNewQuestion}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-extrabold text-white cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    {t('addQuestionBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResetQuestions()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--surface-border)] px-3.5 text-xs font-bold text-[var(--text-secondary)] hover:text-rose-600 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('resetQuestionsBtn')}
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {visibleQuestions.map((q) => (
                  <div key={q.id} className="surface-card rounded-2xl p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="rounded-lg bg-indigo-500/10 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                          #{q.order} · {q.id}
                        </span>
                        <span className="ml-2 rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-800">
                          {q.points} {t('pointsMeta')}
                        </span>
                        <span className="ml-2 text-xs font-semibold text-[var(--text-muted)]">
                          {q.type}
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditQuestion(q)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--surface-border)] px-2.5 text-xs font-bold hover:border-indigo-400 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {t('editQuestion')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteQuestion(q.id)}
                          className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-rose-500/30 text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-3 text-sm font-semibold">
                      {lang === 'kk' ? q.promptKk : q.promptRu}
                    </p>
                    {q.codeSnippet && <CodeBlock code={q.codeSnippet} />}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: SETTINGS */}
          {tab === 'settings' && (
            <div className="surface-card space-y-6 rounded-3xl p-6 sm:p-8">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
                  <Settings className="h-5 w-5 text-indigo-500" />
                  {t('settingsAccessTitle')}
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm font-bold">
                    <span>{t('bjbOpenLabel')}</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.bjbOpen}
                      onChange={(e) => setSettingsForm({ ...settingsForm, bjbOpen: e.target.checked })}
                      className="h-5 w-5 accent-indigo-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm font-bold">
                    <span>{t('tjbOpenLabel')}</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.tjbOpen}
                      onChange={(e) => setSettingsForm({ ...settingsForm, tjbOpen: e.target.checked })}
                      className="h-5 w-5 accent-indigo-600"
                    />
                  </label>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('bjbDurationLabel')}
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={settingsForm.bjbDurationMin}
                      onChange={(e) => setSettingsForm({ ...settingsForm, bjbDurationMin: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('tjbDurationLabel')}
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={settingsForm.tjbDurationMin}
                      onChange={(e) => setSettingsForm({ ...settingsForm, tjbDurationMin: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 font-mono font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--surface-border)] pt-6">
                <h2 className="font-display text-lg font-extrabold">{t('settingsSecurityTitle')}</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('newTjbCodeLabel')}
                    </label>
                    <input
                      type="password"
                      value={settingsForm.newTjbAccessCode}
                      onChange={(e) => setSettingsForm({ ...settingsForm, newTjbAccessCode: e.target.value })}
                      placeholder="••••"
                      className="min-h-[46px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('newBjbCodeLabel')}
                    </label>
                    <input
                      type="password"
                      value={settingsForm.newBjbAccessCode}
                      onChange={(e) => setSettingsForm({ ...settingsForm, newBjbAccessCode: e.target.value })}
                      placeholder="••••"
                      className="min-h-[46px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 font-mono"
                    />
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={settingsForm.disableBjbCode}
                        onChange={(e) => setSettingsForm({ ...settingsForm, disableBjbCode: e.target.checked })}
                        className="accent-rose-600"
                      />
                      {t('disableBjbCodeLabel')}
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('newAdminCodeLabel')}
                    </label>
                    <input
                      type="password"
                      value={settingsForm.newAdminCode}
                      onChange={(e) => setSettingsForm({ ...settingsForm, newAdminCode: e.target.value })}
                      placeholder="••••••"
                      className="min-h-[46px] w-full max-w-md rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--surface-border)] pt-6">
                <h2 className="font-display text-lg font-extrabold">{t('settingsVisibilityTitle')}</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm font-bold">
                    <span>{t('showScoreLabel')}</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.showScoreToStudent}
                      onChange={(e) => setSettingsForm({ ...settingsForm, showScoreToStudent: e.target.checked })}
                      className="h-5 w-5 accent-indigo-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4 text-sm font-bold">
                    <span>{t('showAnswersLabel')}</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.showAnswersToStudent}
                      onChange={(e) => setSettingsForm({ ...settingsForm, showAnswersToStudent: e.target.checked })}
                      className="h-5 w-5 accent-indigo-600"
                    />
                  </label>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('grade5Label')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settingsForm.grade5Min}
                      onChange={(e) => setSettingsForm({ ...settingsForm, grade5Min: e.target.value })}
                      className="min-h-[44px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('grade4Label')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settingsForm.grade4Min}
                      onChange={(e) => setSettingsForm({ ...settingsForm, grade4Min: e.target.value })}
                      className="min-h-[44px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                      {t('grade3Label')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settingsForm.grade3Min}
                      onChange={(e) => setSettingsForm({ ...settingsForm, grade3Min: e.target.value })}
                      className="min-h-[44px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveSettings()}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-6 text-sm font-extrabold text-white shadow-lg disabled:opacity-50 cursor-pointer"
                >
                  {savingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {t('saveSettingsBtn')}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Attempt Review & Manual Grading Modal */}
      <ModalDialog
        open={Boolean(selectedAttempt)}
        onClose={() => setSelectedAttempt(null)}
        title={selectedAttempt ? `${t('manualGradeTitle')} — ${selectedAttempt.fullName}` : ''}
        wide
      >
        {selectedAttempt && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-4">
              <div>
                <div className="font-bold">
                  {selectedAttempt.fullName} ({selectedAttempt.className})
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {selectedAttempt.assessmentType} · {t('variantLabel')} {selectedAttempt.variant} · {formatDuration(selectedAttempt.durationSec)} · ID: {selectedAttempt.attemptId}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={selectedAttempt.status} />
                <span className="rounded-xl bg-indigo-600 px-3 py-1 font-mono text-sm font-extrabold text-white">
                  {selectedAttempt.totalScore}/{selectedAttempt.maxScore} ({selectedAttempt.percentage}%)
                </span>
              </div>
            </div>

            {selectedAttempt.violationReason && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs font-bold text-rose-700 dark:text-rose-300">
                Anti-cheat: {selectedAttempt.violationReason} (count: {selectedAttempt.violationCount})
              </div>
            )}

            <div className="space-y-4">
              {selectedAttemptQuestions.map((q, idx) => {
                const ans = selectedAttempt.answers?.[q.id];
                const qTime = selectedAttempt.questionTimes?.[q.id] || 0;
                const autoPts = selectedAttempt.autoScores?.[q.id];
                return (
                  <div key={q.id} className="rounded-2xl border border-[var(--surface-border)] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-bold">
                        {idx + 1}. {lang === 'kk' ? q.promptKk : q.promptRu}
                      </p>
                      <span className="shrink-0 font-mono text-xs text-[var(--text-muted)]">
                        {t('timeSpent')}: {qTime} {t('secUnit')}
                      </span>
                    </div>

                    {q.codeSnippet && <CodeBlock code={q.codeSnippet} />}

                    <div className="mt-3 rounded-xl bg-[var(--surface-elevated)] p-3 font-mono text-xs whitespace-pre-wrap">
                      <strong>{t('yourAnswer')}: </strong>
                      {ans === undefined || ans === ''
                        ? t('noAnswer')
                        : Array.isArray(ans)
                          ? ans.join(', ')
                          : String(ans)}
                    </div>

                    {!q.manualReview ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-emerald-700 dark:text-emerald-300">
                          <strong>{t('correctAnswer')}:</strong>{' '}
                          {Array.isArray(q.correctAnswer)
                            ? q.correctAnswer.join(', ')
                            : String(q.correctAnswer)}
                        </span>
                        <span className="rounded-lg bg-indigo-500/15 px-2.5 py-1 font-mono font-bold text-indigo-700">
                          {autoPts ?? 0} / {q.points}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center gap-3">
                        <label className="text-xs font-bold text-violet-700 dark:text-violet-300">
                          {t('manualReviewBadge')} (0 – {q.points}):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={q.points}
                          step={0.5}
                          value={manualScoresDraft[q.id] ?? ''}
                          onChange={(e) =>
                            setManualScoresDraft((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          className="min-h-[38px] w-24 rounded-lg border border-violet-500/40 bg-[var(--surface-card)] px-2.5 font-mono text-sm font-bold"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                {t('teacherCommentLabel')}
              </label>
              <textarea
                rows={3}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleUnlock(selectedAttempt.attemptId)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 text-xs font-bold text-amber-800 cursor-pointer"
                >
                  <Unlock className="h-4 w-4" />
                  {t('unlockStudent')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(selectedAttempt.attemptId)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 text-xs font-bold text-rose-700 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  {t('deleteAttempt')}
                </button>
              </div>
              <button
                type="button"
                disabled={savingGrade}
                onClick={() => void handleSaveGrade()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-5 text-sm font-extrabold text-white cursor-pointer"
              >
                {savingGrade ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {t('saveGradeBtn')}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Question Editor Modal */}
      <ModalDialog
        open={Boolean(editingQuestion)}
        onClose={() => setEditingQuestion(null)}
        title={editingQuestion ? `${t('editQuestion')} — ${editingQuestion.id}` : ''}
        wide
      >
        {editingQuestion && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Order</label>
                <input
                  type="number"
                  value={editingQuestion.order}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, order: Number(e.target.value) })}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Type</label>
                <select
                  value={editingQuestion.type}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, type: e.target.value as QuestionType })}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 text-xs font-bold"
                >
                  <option value="single">single</option>
                  <option value="multiple">multiple</option>
                  <option value="short_text">short_text</option>
                  <option value="code_output">code_output</option>
                  <option value="open_explanation">open_explanation</option>
                  <option value="code_write">code_write</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Points</label>
                <input
                  type="number"
                  min={1}
                  value={editingQuestion.points}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, points: Number(e.target.value) })}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Variant</label>
                <select
                  value={editingQuestion.variant}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, variant: e.target.value as 'I' | 'II' })}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-bold"
                >
                  <option value="I">I</option>
                  <option value="II">II</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Сұрақ мәтіні (ҚАЗ)</label>
                <textarea
                  rows={3}
                  value={editingQuestion.promptKk}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, promptKk: e.target.value })}
                  className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Текст вопроса (РУС)</label>
                <textarea
                  rows={3}
                  value={editingQuestion.promptRu}
                  onChange={(e) => setEditingQuestion({ ...editingQuestion, promptRu: e.target.value })}
                  className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Python Code Snippet (optional)</label>
              <textarea
                rows={4}
                value={editingQuestion.codeSnippet}
                onChange={(e) => setEditingQuestion({ ...editingQuestion, codeSnippet: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-[#0b1120] p-3 font-mono text-xs text-slate-100"
              />
            </div>

            {(editingQuestion.type === 'single' || editingQuestion.type === 'multiple') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Жауап нұсқалары ҚАЗ (әр жолға біреу)</label>
                  <textarea
                    rows={4}
                    value={qOptionsKkText}
                    onChange={(e) => setQOptionsKkText(e.target.value)}
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">Варианты РУС (по одному в строке)</label>
                  <textarea
                    rows={4}
                    value={qOptionsRuText}
                    onChange={(e) => setQOptionsRuText(e.target.value)}
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-3 text-xs"
                  />
                </div>
              </div>
            )}

            {editingQuestion.type !== 'open_explanation' && editingQuestion.type !== 'code_write' && (
              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--text-muted)]">
                  Correct Answer (single: index 0..3; multiple: "0, 2"; text: "10, 10.0")
                </label>
                <input
                  type="text"
                  value={qCorrectText}
                  onChange={(e) => setQCorrectText(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 font-mono text-sm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="min-h-[42px] rounded-xl border border-[var(--surface-border)] px-4 text-xs font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={savingQuestion}
                onClick={() => void handleSaveQuestion()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-600 px-5 text-xs font-extrabold text-white cursor-pointer"
              >
                {savingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('saveQuestion')}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
