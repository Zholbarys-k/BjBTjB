import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Header } from './components/Header';
import { ServerSetupModal } from './components/ServerSetupModal';
import { AccessCodePage } from './pages/AccessCodePage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { CompletionPage } from './pages/CompletionPage';
import { ExamPage } from './pages/ExamPage';
import { LandingPage } from './pages/LandingPage';
import { StudentRegisterPage } from './pages/StudentRegisterPage';

const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const StudentPortalPage = lazy(() =>
  import('./pages/StudentPortalPage').then((m) => ({ default: m.StudentPortalPage }))
);
import {
  clearExamSnapshot,
  getAdminToken,
  getCachedPublicConfig,
  loadExamSnapshot,
  setAdminToken as persistAdminToken,
  setCachedPublicConfig,
} from './services/storage';
import { adminLogout, isApiConfigured, logViolation, pingServer } from './services/api';
import type {
  ActiveAttempt,
  AnswerValue,
  AppView,
  AssessmentType,
  PublicConfig,
  StudentPortalData,
  StudentQuestion,
  SubmissionSummary,
} from './types';

export function App() {
  const [view, setView] = useState<AppView>('landing');
  const [selectedType, setSelectedType] = useState<AssessmentType>('TJB');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('informatics');
  const [config, setConfig] = useState<PublicConfig | null>(() => getCachedPublicConfig());
  const [serverConfigured, setServerConfigured] = useState<boolean>(isApiConfigured());
  const [serverConnected, setServerConnected] = useState<boolean>(false);
  const [serverChecking, setServerChecking] = useState<boolean>(isApiConfigured());
  const [apiModalOpen, setApiModalOpen] = useState(false);

  // Active exam state
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttempt | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<StudentQuestion[]>([]);
  const [initialAnswers, setInitialAnswers] = useState<Record<string, AnswerValue>>({});
  const [initialTimes, setInitialTimes] = useState<Record<string, number>>({});
  const [initialIndex, setInitialIndex] = useState(0);
  const [initialViolationCount, setInitialViolationCount] = useState(0);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);

  // Completion summary
  const [summary, setSummary] = useState<SubmissionSummary | null>(null);

  // Admin auth & Student Portal state
  const [adminToken, setAdminToken] = useState<string>(() => getAdminToken());
  const [studentPortalData, setStudentPortalData] = useState<StudentPortalData | null>(null);

  const loadConfig = useCallback(async () => {
    const configured = isApiConfigured();
    setServerConfigured(configured);
    if (!configured) {
      setServerConnected(false);
      setServerChecking(false);
      setConfig(null);
      return;
    }
    setServerChecking(true);
    try {
      const res = await pingServer();
      if (res.ok && res.config) {
        setConfig(res.config);
        setCachedPublicConfig(res.config);
        setServerConnected(true);
      } else {
        setServerConnected(false);
      }
    } catch {
      setServerConnected(false);
    } finally {
      setServerChecking(false);
    }
  }, []);

  // Load server public config & check for interrupted exam (reload / browser reopen anti-cheat!)
  useEffect(() => {
    void loadConfig();

    const snapshot = loadExamSnapshot();
    if (snapshot && snapshot.attempt && !snapshot.cleanlyExited) {
      // Student refreshed or reopened browser mid-exam -> preserve answers & finalize as violation!
      const finalizeInterrupted = async () => {
        try {
          const res = await logViolation({
            attemptId: snapshot.attempt.attemptId,
            sessionToken: snapshot.attempt.sessionToken,
            eventType: 'page_reload',
            details: 'Active session reloaded or reopened in browser',
            answers: snapshot.answers || {},
            questionTimes: snapshot.questionTimes || {},
            forceFinish: true,
          });
          clearExamSnapshot();
          if (res.ok && res.summary) {
            setSummary(res.summary);
            setView('complete');
            return;
          }
        } catch {
          // Keep snapshot saved if offline during reload detection
        }
        setSummary({
          attemptId: snapshot.attempt.attemptId,
          fullName: snapshot.attempt.fullName,
          className: snapshot.attempt.className,
          assessmentType: snapshot.attempt.assessmentType,
          variant: snapshot.attempt.variant,
          status: 'violation',
          violationReason: 'page_reload',
          startedAt: snapshot.attempt.startedAt,
          finishedAt: new Date().toISOString(),
          durationSec: Math.round(
            (Date.now() - new Date(snapshot.attempt.startedAt).getTime()) / 1000
          ),
          showScore: false,
          showAnswers: false,
        });
        setView('complete');
      };
      void finalizeInterrupted();
    }
  }, [loadConfig]);

  const handleSelectAssessment = (type: AssessmentType) => {
    setSelectedType(type);
    const requiresCode = config
      ? type === 'TJB'
        ? config.tjbAccessEnabled
        : config.bjbAccessEnabled
      : type === 'TJB';

    if (requiresCode) {
      setView('access_code');
    } else {
      setView('register');
    }
  };

  const handleStartExam = (payload: {
    attempt: ActiveAttempt;
    questions: StudentQuestion[];
    serverTimeOffsetMs: number;
  }) => {
    setActiveAttempt(payload.attempt);
    setActiveQuestions(payload.questions);
    setInitialAnswers({});
    setInitialTimes({});
    setInitialIndex(0);
    setInitialViolationCount(payload.attempt.violationCount || 0);
    setServerTimeOffsetMs(payload.serverTimeOffsetMs);
    setView('exam');
  };

  const handleOpenAdmin = () => {
    if (adminToken) setView('admin_dashboard');
    else setView('admin_login');
  };

  const handleGlobalLogout = () => {
    if (view === 'admin_dashboard' && adminToken) {
      const tok = adminToken;
      persistAdminToken('');
      setAdminToken('');
      setView('landing');
      void adminLogout(tok).catch(() => {});
      return;
    }
    if (view === 'student_portal') {
      setStudentPortalData(null);
      setView('landing');
    }
  };

  const isDarkHeroView =
    view === 'landing' || view === 'access_code' || view === 'admin_login';

  return (
    <div className="min-h-dvh">
      {view !== 'exam' && (
        <Header
          dark={isDarkHeroView}
          onLogoClick={() => setView('landing')}
          onOpenAdmin={handleOpenAdmin}
          showAdminButton={view !== 'admin_dashboard' && view !== 'student_portal'}
          onLogout={
            view === 'admin_dashboard' || view === 'student_portal'
              ? handleGlobalLogout
              : undefined
          }
        />
      )}

      {view === 'landing' && (
        <LandingPage
          config={config}
          selectedSubjectId={selectedSubjectId}
          onSelectSubject={setSelectedSubjectId}
          serverConfigured={serverConfigured}
          serverConnected={serverConnected}
          serverChecking={serverChecking}
          onSelectAssessment={handleSelectAssessment}
          onOpenApiSetup={() => setApiModalOpen(true)}
        />
      )}

      {view === 'access_code' && (
        <AccessCodePage
          assessmentType={selectedType}
          onVerified={() => setView('register')}
          onBack={() => setView('landing')}
          onOpenApiSetup={() => setApiModalOpen(true)}
        />
      )}

      {view === 'register' && (
        <StudentRegisterPage
          assessmentType={selectedType}
          config={config}
          selectedSubjectId={selectedSubjectId}
          onSelectSubject={setSelectedSubjectId}
          onStartExam={handleStartExam}
          onBack={() => setView('landing')}
          onOpenApiSetup={() => setApiModalOpen(true)}
        />
      )}

      {view === 'exam' && activeAttempt && (
        <ExamPage
          attempt={activeAttempt}
          questions={activeQuestions}
          initialAnswers={initialAnswers}
          initialTimes={initialTimes}
          initialIndex={initialIndex}
          initialViolationCount={initialViolationCount}
          maxWarnings={config?.maxWarnings ?? 3}
          serverTimeOffsetMs={serverTimeOffsetMs}
          onFinish={(s) => {
            setSummary(s);
            setActiveAttempt(null);
            setView('complete');
          }}
        />
      )}

      {view === 'complete' && summary && (
        <CompletionPage summary={summary} onGoHome={() => setView('landing')} />
      )}

      {view === 'admin_login' && (
        <AdminLoginPage
          config={config}
          onSuccess={(tok) => {
            setAdminToken(tok);
            setView('admin_dashboard');
          }}
          onStudentSuccess={(portalData) => {
            setStudentPortalData(portalData);
            setView('student_portal');
          }}
          onBack={() => setView('landing')}
          onOpenApiSetup={() => setApiModalOpen(true)}
        />
      )}

      {view === 'student_portal' && studentPortalData && (
        <Suspense fallback={<div className="p-12 text-center text-sm font-semibold">Жүктелуде...</div>}>
          <StudentPortalPage
            data={studentPortalData}
            onLogout={() => {
              setStudentPortalData(null);
              setView('landing');
            }}
          />
        </Suspense>
      )}

      {view === 'admin_dashboard' && adminToken && (
        <Suspense fallback={<div className="p-12 text-center text-sm font-semibold">Жүктелуде...</div>}>
          <AdminDashboardPage
            adminToken={adminToken}
            onLogout={() => {
              setAdminToken('');
              setView('landing');
            }}
            onConfigUpdated={() => void loadConfig()}
            onOpenApiSetup={() => setApiModalOpen(true)}
          />
        </Suspense>
      )}

      <ServerSetupModal
        open={apiModalOpen}
        onClose={() => setApiModalOpen(false)}
        onSaved={() => void loadConfig()}
      />
    </div>
  );
}
export default App;
