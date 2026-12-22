export type Language = 'kk' | 'ru';

export type AssessmentType = 'BJB' | 'TJB';

export type VariantType = 'I' | 'II';

export type AttemptStatus =
  | 'in_progress'
  | 'completed'
  | 'auto_submitted'
  | 'violation'
  | 'pending_review';

export type QuestionType =
  | 'single'
  | 'multiple'
  | 'short_text'
  | 'code_output'
  | 'open_explanation'
  | 'code_write';

export interface SubjectItem {
  id: string;
  nameKk: string;
  nameRu: string;
  active: boolean;
  order: number;
}

export interface ClassItem {
  id: string;
  name: string;
  grade: string;
  active: boolean;
  order: number;
}

export type StaffRole = 'admin' | 'teacher';

export interface StaffSessionInfo {
  role: StaffRole;
  username: string;
  fullName: string;
  assignedSubjects: string[];
  assignedClasses: string[];
}

export interface TeacherAccount {
  teacherId: string;
  username: string;
  fullName: string;
  assignedSubjects: string[];
  assignedClasses: string[];
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicConfig {
  bjbOpen: boolean;
  tjbOpen: boolean;
  bjbDurationMin: number;
  tjbDurationMin: number;
  bjbAccessEnabled: boolean;
  tjbAccessEnabled: boolean;
  showScoreToStudent: boolean;
  showAnswersToStudent: boolean;
  grade5Min: number;
  grade4Min: number;
  grade3Min: number;
  maxWarnings?: number;
  platformTitle: string;
  subjectKk: string;
  subjectRu: string;
  bjbQuestionCount: number;
  tjbQuestionCount: number;
  bjbMaxScore: number;
  tjbMaxScore: number;
  adminConfigured: boolean;
  subjects?: SubjectItem[];
  classes?: ClassItem[];
  questionStats?: Record<string, { count: number; maxScore: number }>;
}

export interface StudentQuestion {
  id: string;
  subjectId?: string;
  grade?: string;
  assessmentType: AssessmentType;
  variant: VariantType;
  order: number;
  type: QuestionType;
  topicKk: string;
  topicRu: string;
  promptKk: string;
  promptRu: string;
  codeSnippet: string;
  optionsKk: string[];
  optionsRu: string[];
  points: number;
  manualReview: boolean;
  placeholderKk?: string;
  placeholderRu?: string;
}

export interface AdminQuestion extends StudentQuestion {
  correctAnswer: number | number[] | string | string[];
  explanationKk: string;
  explanationRu: string;
}

export type AnswerValue = number | number[] | string;

export interface ActiveAttempt {
  attemptId: string;
  sessionToken: string;
  fullName: string;
  className: string;
  subjectId?: string;
  subject: string;
  gradeLevel?: string;
  assessmentType: AssessmentType;
  variant: VariantType;
  status: AttemptStatus;
  startedAt: string;
  expiresAt: string;
  durationMin: number;
  maxScore: number;
  violationCount: number;
}

export interface StudentReviewItem {
  id: string;
  promptKk: string;
  promptRu: string;
  studentAnswer: AnswerValue | undefined;
  correctAnswer: number | number[] | string | string[];
  explanationKk: string;
  explanationRu: string;
  points: number;
  earned: number | undefined;
  manualReview: boolean;
}

export interface SubmissionSummary {
  attemptId: string;
  fullName: string;
  className: string;
  assessmentType: AssessmentType;
  variant: VariantType;
  status: AttemptStatus;
  violationReason: string;
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  showScore: boolean;
  showAnswers: boolean;
  autoScore?: number;
  manualScore?: number;
  totalScore?: number;
  maxScore?: number;
  percentage?: number;
  grade?: string;
  review?: StudentReviewItem[];
}

export interface AdminAttempt {
  attemptId: string;
  studentKey: string;
  fullName: string;
  className: string;
  subjectId?: string;
  subject: string;
  gradeLevel?: string;
  assessmentType: AssessmentType;
  variant: VariantType;
  status: AttemptStatus;
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
  autoScores: Record<string, number>;
  manualScores: Record<string, number>;
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  grade: string;
  startedAt: string;
  expiresAt: string;
  finishedAt: string;
  durationSec: number;
  violationCount: number;
  violationReason: string;
  lastHeartbeatAt: string;
  userAgent: string;
  unlockedAt: string;
  teacherComment: string;
}

export interface AntiCheatLog {
  logId: string;
  attemptId: string;
  fullName: string;
  className: string;
  assessmentType: string;
  variant: string;
  eventType: string;
  details: string;
  timestamp: string;
  userAgent: string;
}

export interface AdminStats {
  totalAttempts: number;
  completed: number;
  pendingReview: number;
  violations: number;
  inProgress: number;
  autoSubmitted: number;
  avgPercentage: number;
}

export type AppView =
  | 'landing'
  | 'access_code'
  | 'register'
  | 'exam'
  | 'complete'
  | 'admin_login'
  | 'admin_dashboard'
  | 'student_portal';

export interface StudentPortalTask {
  id: string;
  promptKk: string;
  promptRu: string;
  points: number;
  manualReview: boolean;
  studentAnswer: AnswerValue | undefined;
  earned: number | undefined;
  correctAnswer?: number | number[] | string | string[];
  explanationKk?: string;
  explanationRu?: string;
}

export interface StudentPortalAttempt {
  attemptId: string;
  fullName: string;
  className: string;
  subjectId: string;
  subject: string;
  assessmentType: AssessmentType;
  variant: VariantType;
  status: AttemptStatus;
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  grade: string;
  durationSec: number;
  startedAt: string;
  finishedAt: string;
  teacherComment: string;
  tasks: StudentPortalTask[];
}

export interface StudentRankingEntry {
  fullName: string;
  className: string;
  subjectId: string;
  subject: string;
  assessmentType: AssessmentType;
  totalScore: number;
  maxScore: number;
  percentage: number;
  grade: string;
  isMe: boolean;
}

export interface StudentPortalData {
  student: { fullName: string; className: string };
  myStats: {
    totalWorks: number;
    avgPercentage: number;
    qualityPercentage: number;
    highQualityCount: number;
  };
  myAttempts: StudentPortalAttempt[];
  rankings: StudentRankingEntry[];
  subjects: SubjectItem[];
  showAnswers: boolean;
}

export interface LocalExamSnapshot {
  attempt: ActiveAttempt;
  questions: StudentQuestion[];
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
  currentIndex: number;
  serverTimeOffsetMs: number;
  pendingSync: boolean;
  cleanlyExited: boolean;
  violationCount: number;
}
