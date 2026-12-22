import type {
  ActiveAttempt,
  AdminAttempt,
  AdminQuestion,
  AdminStats,
  AnswerValue,
  AntiCheatLog,
  AssessmentType,
  PublicConfig,
  StudentQuestion,
  SubmissionSummary,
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
  overrideUrl?: string
): Promise<T> {
  const url = (overrideUrl ?? getStoredApiUrl()).trim();
  if (!url) {
    throw new ApiNotConfiguredError();
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);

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

    const data = (await res.json()) as T;
    return data;
  } finally {
    window.clearTimeout(timeout);
  }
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
  }>('getPublicConfig', {}, overrideUrl);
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

export async function adminLogin(code: string) {
  return postApi<{
    ok: boolean;
    adminToken?: string;
    expiresAt?: string;
    error?: string;
    message?: string;
    remainingAttempts?: number;
  }>('adminLogin', {
    code,
    deviceId: getDeviceId(),
  });
}

export async function adminLogout(adminToken: string) {
  return postApi<{ ok: boolean }>('adminLogout', { adminToken });
}

export async function adminGetDashboard(adminToken: string) {
  return postApi<{
    ok: boolean;
    attempts: AdminAttempt[];
    logs: AntiCheatLog[];
    questions: AdminQuestion[];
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
