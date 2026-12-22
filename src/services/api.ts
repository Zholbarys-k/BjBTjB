import type {
  ActiveAttempt,
  AdminAttempt,
  AdminQuestion,
  AdminStats,
  AnswerValue,
  AntiCheatLog,
  AssessmentType,
  ClassItem,
  PublicConfig,
  StaffSessionInfo,
  StudentPortalData,
  StudentQuestion,
  SubjectItem,
  SubmissionSummary,
  TeacherAccount,
} from '../types';
import { getDeviceId, getStoredApiUrl } from './storage';

export interface ApiBaseResponse {
  ok: boolean;
  error?: string;
  message?: string;
  serverTime?: string;
  serverTimeMs?: number;
}

export class ApiNotConfiguredError extends Error {
  constructor() {
    super('APPS_SCRIPT_URL_NOT_CONFIGURED');
    this.name = 'ApiNotConfiguredError';
  }
}

export function isApiConfigured(): boolean {
  return Boolean(getStoredApiUrl());
}

export async function postApi<T extends ApiBaseResponse>(
  action: string,
  payload: Record<string, unknown> = {},
  overrideUrl?: string,
  retries = 0
): Promise<T> {
  const url = (overrideUrl ?? getStoredApiUrl()).trim();
  if (!url) {
    throw new ApiNotConfiguredError();
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);

    try {
      // text/plain avoids CORS preflight OPTIONS requests, which Google Apps Script does not handle
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({ action, ...payload }),
        redirect: 'follow',
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      return (await res.json()) as T;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => window.setTimeout(r, 700));
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }
  throw lastError;
}

export function sendBeaconEvent(action: string, payload: Record<string, unknown>): boolean {
  const url = getStoredApiUrl().trim();
  if (!url || typeof navigator === 'undefined' || !navigator.sendBeacon) return false;
  try {
    const blob = new Blob([JSON.stringify({ action, ...payload })], {
      type: 'text/plain;charset=utf-8',
    });
    return navigator.sendBeacon(url, blob);
  } catch {
    return false;
  }
}

export async function pingServer(overrideUrl?: string) {
  return postApi<{
    ok: boolean;
    service: string;
    serverTime: string;
    serverTimeMs: number;
    config: PublicConfig;
  }>('getPublicConfig', {}, overrideUrl, 1);
}

export async function verifyAccessCode(assessmentType: AssessmentType, code: string) {
  return postApi<{
    ok: boolean;
    verified: boolean;
    unlockToken?: string;
    locked?: boolean;
    lockedUntil?: number;
    remainingSec?: number;
    remainingAttempts?: number;
  }>('verifyAccessCode', {
    assessmentType,
    code,
    deviceId: getDeviceId(),
  });
}

export async function startAttempt(params: {
  assessmentType: AssessmentType;
  fullName: string;
  className: string;
  subjectId: string;
  unlockToken: string;
}) {
  return postApi<{
    ok: boolean;
    attempt?: ActiveAttempt;
    questions?: StudentQuestion[];
    error?: string;
    status?: string;
    message?: string;
    serverTime?: string;
    serverTimeMs?: number;
  }>('startAttempt', {
    ...params,
    deviceId: getDeviceId(),
    userAgent: navigator.userAgent,
  });
}

export async function saveAnswers(params: {
  attemptId: string;
  sessionToken: string;
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
}) {
  return postApi<{
    ok: boolean;
    saved?: boolean;
    expired?: boolean;
    status?: string;
    savedAt?: string;
    serverTime?: string;
    serverTimeMs?: number;
  }>('saveAnswers', params);
}

export async function sendHeartbeat(params: {
  attemptId: string;
  sessionToken: string;
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
}) {
  return postApi<{
    ok: boolean;
    saved?: boolean;
    status?: string;
    violationCount?: number;
    violationReason?: string;
    expiresAt?: string;
    serverTime?: string;
    serverTimeMs?: number;
  }>('heartbeat', params);
}

export async function logViolation(params: {
  attemptId: string;
  sessionToken: string;
  eventType: string;
  details: string;
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
  forceFinish?: boolean;
}) {
  return postApi<{
    ok: boolean;
    warning?: boolean;
    finished?: boolean;
    alreadyFinished?: boolean;
    violationCount?: number;
    status?: string;
    violationReason?: string;
    summary?: SubmissionSummary;
  }>('logViolation', {
    ...params,
    userAgent: navigator.userAgent,
  });
}

export async function submitAttempt(params: {
  attemptId: string;
  sessionToken: string;
  answers: Record<string, AnswerValue>;
  questionTimes: Record<string, number>;
  submitReason: 'manual' | 'time_expired' | 'violation';
}) {
  return postApi<{
    ok: boolean;
    alreadySubmitted?: boolean;
    summary?: SubmissionSummary;
  }>('submitAttempt', params);
}

export async function studentGetPortal(fullName: string, className: string) {
  return postApi<{ ok: boolean; error?: string; message?: string } & Partial<StudentPortalData>>(
    'studentGetPortal',
    { fullName, className }
  );
}

export async function adminLogin(code: string) {
  return postApi<{
    ok: boolean;
    adminToken?: string;
    role?: 'admin';
    fullName?: string;
    expiresAt?: string;
    error?: string;
    message?: string;
    remainingAttempts?: number;
  }>('adminLogin', {
    code,
    deviceId: getDeviceId(),
  });
}

export async function teacherLogin(username: string, password: string) {
  return postApi<{
    ok: boolean;
    adminToken?: string;
    role?: 'teacher';
    fullName?: string;
    username?: string;
    expiresAt?: string;
    error?: string;
    message?: string;
    remainingAttempts?: number;
  }>('teacherLogin', {
    username,
    password,
    deviceId: getDeviceId(),
  });
}

export async function adminLogout(adminToken: string) {
  return postApi<{ ok: boolean }>('adminLogout', { adminToken });
}

export async function adminGetDashboard(adminToken: string) {
  return postApi<{
    ok: boolean;
    sessionInfo?: StaffSessionInfo;
    attempts: AdminAttempt[];
    logs: AntiCheatLog[];
    questions: AdminQuestion[];
    subjects?: SubjectItem[];
    classes?: ClassItem[];
    teachers?: TeacherAccount[];
    settings: PublicConfig;
    stats: AdminStats;
    serverTime: string;
  }>('adminGetDashboard', { adminToken });
}

export async function adminGradeAttempt(params: {
  adminToken: string;
  attemptId: string;
  manualScores: Record<string, number>;
  teacherComment: string;
}) {
  return postApi<{ ok: boolean; error?: string; message?: string }>('adminGradeAttempt', params);
}

export async function adminUnlockAttempt(adminToken: string, attemptId: string) {
  return postApi<{ ok: boolean; error?: string; message?: string }>('adminUnlockAttempt', {
    adminToken,
    attemptId,
  });
}

export async function adminDeleteAttempt(adminToken: string, attemptId: string) {
  return postApi<{ ok: boolean; error?: string; message?: string }>('adminDeleteAttempt', {
    adminToken,
    attemptId,
  });
}

export async function adminUpdateSettings(adminToken: string, settings: Record<string, unknown>) {
  return postApi<{
    ok: boolean;
    settings?: PublicConfig;
    error?: string;
    message?: string;
  }>('adminUpdateSettings', {
    adminToken,
    settings,
  });
}

export async function adminSaveQuestion(adminToken: string, question: AdminQuestion) {
  return postApi<{
    ok: boolean;
    questions?: AdminQuestion[];
    error?: string;
    message?: string;
  }>('adminSaveQuestion', {
    adminToken,
    question,
  });
}

export async function adminDeleteQuestion(adminToken: string, questionId: string) {
  return postApi<{
    ok: boolean;
    questions?: AdminQuestion[];
    error?: string;
    message?: string;
  }>('adminDeleteQuestion', {
    adminToken,
    questionId,
  });
}

export async function adminResetQuestions(adminToken: string) {
  return postApi<{
    ok: boolean;
    questions?: AdminQuestion[];
    error?: string;
    message?: string;
  }>('adminResetQuestions', { adminToken });
}

export async function adminSaveSubject(adminToken: string, subject: Partial<SubjectItem>) {
  return postApi<{
    ok: boolean;
    subjects?: SubjectItem[];
    error?: string;
    message?: string;
  }>('adminSaveSubject', { adminToken, subject });
}

export async function adminDeleteSubject(adminToken: string, subjectId: string) {
  return postApi<{
    ok: boolean;
    subjects?: SubjectItem[];
    error?: string;
    message?: string;
  }>('adminDeleteSubject', { adminToken, subjectId });
}

export async function adminSaveClass(adminToken: string, classItem: Partial<ClassItem>) {
  return postApi<{
    ok: boolean;
    classes?: ClassItem[];
    error?: string;
    message?: string;
  }>('adminSaveClass', { adminToken, classItem });
}

export async function adminDeleteClass(adminToken: string, classId: string) {
  return postApi<{
    ok: boolean;
    classes?: ClassItem[];
    error?: string;
    message?: string;
  }>('adminDeleteClass', { adminToken, classId });
}

export async function adminSaveTeacher(
  adminToken: string,
  teacher: Partial<TeacherAccount> & { password?: string }
) {
  return postApi<{
    ok: boolean;
    teachers?: TeacherAccount[];
    error?: string;
    message?: string;
  }>('adminSaveTeacher', { adminToken, teacher });
}

export async function adminDeleteTeacher(adminToken: string, teacherId: string) {
  return postApi<{
    ok: boolean;
    teachers?: TeacherAccount[];
    error?: string;
    message?: string;
  }>('adminDeleteTeacher', { adminToken, teacherId });
}

export async function adminClearLogs(adminToken: string) {
  return postApi<{
    ok: boolean;
    logs?: AntiCheatLog[];
    error?: string;
    message?: string;
  }>('adminClearLogs', { adminToken });
}
