/**
 * БЖБ / ТЖБ ONLINE — Информатика
 * Google Apps Script Server-Side API (Google Sheets Backend)
 *
 * Нұсқаулық / Инструкция: backend/apps-script/README.md
 * 1. Google Sheets файлын ашып, Extensions -> Apps Script бөліміне осы кодты қойыңыз.
 * 2. setupDatabase() функциясын 1 рет іске қосыңыз.
 * 3. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 * 4. Шыққан Web App URL сілтемесін .env (VITE_APPS_SCRIPT_URL) немесе сайттағы API баптауларына енгізіңіз.
 */

const SHEETS = {
  ATTEMPTS: 'Attempts',
  LOGS: 'AntiCheatLogs',
  QUESTIONS: 'Questions',
  SETTINGS: 'Settings',
  ACCESS: 'AccessAttempts',
  ADMIN_SESSIONS: 'AdminSessions',
};

const MAX_CODE_FAILS = 3;
const CODE_LOCKOUT_MS = 5 * 60 * 1000; // 5 минут
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000; // 8 сағат
const UNLOCK_TOKEN_MS = 30 * 60 * 1000; // 30 минут

const DEFAULT_SETTINGS = {
  bjbOpen: 'true',
  tjbOpen: 'true',
  bjbDurationMin: '25',
  tjbDurationMin: '40',
  bjbAccessEnabled: 'false',
  tjbAccessEnabled: 'true',
  showScoreToStudent: 'true',
  showAnswersToStudent: 'false',
  grade5Min: '85',
  grade4Min: '65',
  grade3Min: '40',
  platformTitle: 'БЖБ / ТЖБ ONLINE',
  subjectKk: 'Информатика',
  subjectRu: 'Информатика',
  tjbVariantCounter: '0',
  heartbeatTimeoutSec: '90',
};

/**
 * Қауіпсіз бастапқы орнату — Google Apps Script редакторынан бір рет іске қосыңыз.
 * Құпия кодтар Script Properties ішінде salted SHA-256 хэш түрінде сақталады.
 */
function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet_(ss, SHEETS.ATTEMPTS, [
    'attemptId', 'sessionToken', 'studentKey', 'fullName', 'className', 'subject',
    'assessmentType', 'variant', 'status', 'answersJson', 'questionTimesJson',
    'autoScoresJson', 'manualScoresJson', 'autoScore', 'manualScore', 'totalScore',
    'maxScore', 'percentage', 'grade', 'startedAt', 'expiresAt', 'finishedAt',
    'durationSec', 'violationCount', 'violationReason', 'lastHeartbeatAt',
    'userAgent', 'unlockedAt', 'teacherComment',
  ]);

  ensureSheet_(ss, SHEETS.LOGS, [
    'logId', 'attemptId', 'fullName', 'className', 'assessmentType',
    'variant', 'eventType', 'details', 'timestamp', 'userAgent',
  ]);

  ensureSheet_(ss, SHEETS.QUESTIONS, [
    'id', 'assessmentType', 'variant', 'order', 'type', 'topicKk', 'topicRu',
    'promptKk', 'promptRu', 'codeSnippet', 'optionsJsonKk', 'optionsJsonRu',
    'correctAnswerJson', 'points', 'manualReview', 'explanationKk',
    'explanationRu', 'placeholderKk', 'placeholderRu',
  ]);

  ensureSheet_(ss, SHEETS.SETTINGS, ['key', 'value', 'updatedAt']);

  ensureSheet_(ss, SHEETS.ACCESS, [
    'deviceKey', 'assessmentType', 'failCount', 'lockedUntil', 'updatedAt',
  ]);

  ensureSheet_(ss, SHEETS.ADMIN_SESSIONS, ['token', 'createdAt', 'expiresAt']);

  // Seed default settings if empty
  const settings = getSettingsMap_();
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (settings[k] === undefined || settings[k] === '') {
      setSetting_(k, DEFAULT_SETTINGS[k]);
    }
  });

  // Seed hashed secrets in Script Properties
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET_SALT')) {
    props.setProperty('SECRET_SALT', Utilities.getUuid() + '-' + Utilities.getUuid());
  }

  // ТЖБ кіру коды (әдепкі: Script Properties ішіндегі TJB_INIT_CODE немесе 2281)
  if (!props.getProperty('TJB_ACCESS_HASH')) {
    const tjbCode = props.getProperty('TJB_INIT_CODE') || '2281';
    props.setProperty('TJB_ACCESS_HASH', hashSecret_(tjbCode));
  }

  // Мұғалім панелі коды (Міндетті түрде Script Properties-тегі ADMIN_INIT_CODE арқылы немесе setAdminCode() функциясымен өзгертіңіз!)
  if (!props.getProperty('ADMIN_CODE_HASH')) {
    const adminInit = props.getProperty('ADMIN_INIT_CODE');
    if (adminInit) {
      props.setProperty('ADMIN_CODE_HASH', hashSecret_(adminInit));
      props.deleteProperty('ADMIN_INIT_CODE');
    } else {
      Logger.log('ЕСКЕРТУ: Мұғалім коды орнатылмаған! setAdminCode("ЖаңаҚұпияКод") функциясын іске қосыңыз.');
    }
  }

  // Seed default question bank if Questions sheet is empty
  const qSheet = ss.getSheetByName(SHEETS.QUESTIONS);
  if (qSheet.getLastRow() <= 1) {
    seedDefaultQuestions_();
  }

  Logger.log('Дерекқор сәтті дайындалды! Барлық парақтар құрылды.');
  return { ok: true, message: 'Database initialized successfully' };
}

/**
 * Мұғалім кодын қауіпсіз орнату (Apps Script редакторынан шақырыңыз).
 */
function setAdminCode(newCode) {
  const cleaned = String(newCode || '').trim();
  if (cleaned.length < 4) {
    throw new Error('Мұғалім коды кемінде 4 таңбадан тұруы керек.');
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET_SALT')) {
    props.setProperty('SECRET_SALT', Utilities.getUuid() + '-' + Utilities.getUuid());
  }
  props.setProperty('ADMIN_CODE_HASH', hashSecret_(cleaned));
  Logger.log('Мұғалім коды сәтті жаңартылды (SHA-256 хэш ретінде сақталды).');
}

/**
 * ТЖБ кіру кодын өзгерту (Apps Script редакторынан шақырыңыз).
 */
function setTjbAccessCode(newCode) {
  const cleaned = String(newCode || '').trim();
  if (cleaned.length < 3) {
    throw new Error('ТЖБ коды кемінде 3 таңбадан тұруы керек.');
  }
  const props = PropertiesService.getScriptProperties();
  props.setProperty('TJB_ACCESS_HASH', hashSecret_(cleaned));
  Logger.log('ТЖБ кіру коды сәтті жаңартылды.');
}

/**
 * БЖБ кіру кодын өзгерту (Apps Script редакторынан шақырыңыз).
 */
function setBjbAccessCode(newCode) {
  const cleaned = String(newCode || '').trim();
  const props = PropertiesService.getScriptProperties();
  if (!cleaned) {
    props.deleteProperty('BJB_ACCESS_HASH');
    setSetting_('bjbAccessEnabled', 'false');
    Logger.log('БЖБ кіру коды өшірілді.');
    return;
  }
  props.setProperty('BJB_ACCESS_HASH', hashSecret_(cleaned));
  setSetting_('bjbAccessEnabled', 'true');
  Logger.log('БЖБ кіру коды сәтті жаңартылды.');
}

// ======================= HTTP ENTRY POINTS =======================

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'ping';
    if (action === 'ping' || action === 'getPublicConfig') {
      return jsonResponse_({
        ok: true,
        service: 'BJB-TJB-ONLINE',
        serverTime: nowIso_(),
        serverTimeMs: Date.now(),
        config: getPublicConfig_(),
      });
    }
    return jsonResponse_({ ok: false, error: 'Unsupported GET action' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let lockAcquired = false;
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '');

    // Read-only actions don't strictly need a write lock
    const writeActions = [
      'verifyAccessCode', 'startAttempt', 'saveAnswers', 'heartbeat',
      'logViolation', 'submitAttempt', 'adminLogin', 'adminLogout',
      'adminGradeAttempt', 'adminUnlockAttempt', 'adminDeleteAttempt',
      'adminUpdateSettings', 'adminSaveQuestion', 'adminDeleteQuestion',
      'adminResetQuestions',
    ];
    if (writeActions.indexOf(action) !== -1) {
      lockAcquired = lock.tryLock(15000);
      if (!lockAcquired) {
        return jsonResponse_({ ok: false, error: 'SERVER_BUSY', message: 'Сервер бос емес, 1-2 секундтан кейін қайталап көріңіз.' });
      }
    }

    switch (action) {
      case 'ping':
      case 'getPublicConfig':
        return jsonResponse_({
          ok: true,
          service: 'BJB-TJB-ONLINE',
          serverTime: nowIso_(),
          serverTimeMs: Date.now(),
          config: getPublicConfig_(),
        });

      case 'verifyAccessCode':
        return jsonResponse_(handleVerifyAccessCode_(body));

      case 'checkStudentStatus':
        return jsonResponse_(handleCheckStudentStatus_(body));

      case 'startAttempt':
        return jsonResponse_(handleStartAttempt_(body));

      case 'saveAnswers':
        return jsonResponse_(handleSaveAnswers_(body));

      case 'heartbeat':
        return jsonResponse_(handleHeartbeat_(body));

      case 'logViolation':
        return jsonResponse_(handleLogViolation_(body));

      case 'submitAttempt':
        return jsonResponse_(handleSubmitAttempt_(body));

      case 'adminLogin':
        return jsonResponse_(handleAdminLogin_(body));

      case 'adminLogout':
        return jsonResponse_(handleAdminLogout_(body));

      case 'adminGetDashboard':
        return jsonResponse_(handleAdminGetDashboard_(body));

      case 'adminGetAttemptDetail':
        return jsonResponse_(handleAdminGetAttemptDetail_(body));

      case 'adminGradeAttempt':
        return jsonResponse_(handleAdminGradeAttempt_(body));

      case 'adminUnlockAttempt':
        return jsonResponse_(handleAdminUnlockAttempt_(body));

      case 'adminDeleteAttempt':
        return jsonResponse_(handleAdminDeleteAttempt_(body));

      case 'adminUpdateSettings':
        return jsonResponse_(handleAdminUpdateSettings_(body));

      case 'adminSaveQuestion':
        return jsonResponse_(handleAdminSaveQuestion_(body));

      case 'adminDeleteQuestion':
        return jsonResponse_(handleAdminDeleteQuestion_(body));

      case 'adminResetQuestions':
        return jsonResponse_(handleAdminResetQuestions_(body));

      default:
        return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION', message: 'Белгісіз әрекет: ' + action });
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'SERVER_ERROR',
      message: String(err && err.message ? err.message : err),
    });
  } finally {
    if (lockAcquired) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}

// ======================= PUBLIC CONFIG =======================

function getPublicConfig_() {
  const s = getSettingsMap_();
  const props = PropertiesService.getScriptProperties();
  return {
    bjbOpen: s.bjbOpen !== 'false',
    tjbOpen: s.tjbOpen !== 'false',
    bjbDurationMin: Number(s.bjbDurationMin || 25),
    tjbDurationMin: Number(s.tjbDurationMin || 40),
    bjbAccessEnabled: s.bjbAccessEnabled === 'true' && Boolean(props.getProperty('BJB_ACCESS_HASH')),
    tjbAccessEnabled: s.tjbAccessEnabled !== 'false' && Boolean(props.getProperty('TJB_ACCESS_HASH')),
    showScoreToStudent: s.showScoreToStudent !== 'false',
    showAnswersToStudent: s.showAnswersToStudent === 'true',
    grade5Min: Number(s.grade5Min || 85),
    grade4Min: Number(s.grade4Min || 65),
    grade3Min: Number(s.grade3Min || 40),
    platformTitle: s.platformTitle || 'БЖБ / ТЖБ ONLINE',
    subjectKk: s.subjectKk || 'Информатика',
    subjectRu: s.subjectRu || 'Информатика',
    bjbQuestionCount: getQuestionsFor_('BJB', 'I').length,
    tjbQuestionCount: getQuestionsFor_('TJB', 'I').length,
    bjbMaxScore: sumMaxScore_(getQuestionsFor_('BJB', 'I')),
    tjbMaxScore: sumMaxScore_(getQuestionsFor_('TJB', 'I')),
    adminConfigured: Boolean(props.getProperty('ADMIN_CODE_HASH')),
  };
}

// ======================= ACCESS CODE CHECK =======================

function handleVerifyAccessCode_(body) {
  const assessmentType = normalizeType_(body.assessmentType);
  const code = String(body.code || '').trim();
  const deviceKey = String(body.deviceId || 'unknown').slice(0, 80);

  if (!assessmentType) {
    return { ok: false, error: 'INVALID_TYPE' };
  }

  const s = getSettingsMap_();
  const props = PropertiesService.getScriptProperties();
  const required = assessmentType === 'TJB'
    ? (s.tjbAccessEnabled !== 'false' && Boolean(props.getProperty('TJB_ACCESS_HASH')))
    : (s.bjbAccessEnabled === 'true' && Boolean(props.getProperty('BJB_ACCESS_HASH')));

  if (!required) {
    return {
      ok: true,
      verified: true,
      unlockToken: issueUnlockToken_(assessmentType, deviceKey),
    };
  }

  const now = Date.now();
  const accessSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ACCESS);
  const rows = readTable_(accessSheet);
  const existing = rows.find(function (r) {
    return r.deviceKey === deviceKey && r.assessmentType === assessmentType;
  });

  if (existing && Number(existing.lockedUntil || 0) > now) {
    const remainingSec = Math.ceil((Number(existing.lockedUntil) - now) / 1000);
    return {
      ok: true,
      verified: false,
      locked: true,
      lockedUntil: Number(existing.lockedUntil),
      remainingSec: remainingSec,
      remainingAttempts: 0,
    };
  }

  const targetHash = assessmentType === 'TJB'
    ? props.getProperty('TJB_ACCESS_HASH')
    : props.getProperty('BJB_ACCESS_HASH');

  if (hashSecret_(code) === targetHash) {
    // Clear lockout row if exists
    if (existing) {
      updateRowByIndex_(accessSheet, existing._rowIndex, {
        failCount: 0,
        lockedUntil: 0,
        updatedAt: nowIso_(),
      });
    }
    return {
      ok: true,
      verified: true,
      unlockToken: issueUnlockToken_(assessmentType, deviceKey),
      serverTime: nowIso_(),
    };
  }

  // Wrong code: increment fail count
  const prevFails = (existing && Number(existing.lockedUntil || 0) <= now && existing.failCount >= MAX_CODE_FAILS)
    ? 0
    : Number(existing ? existing.failCount : 0);
  const newFails = prevFails + 1;
  const lockedUntil = newFails >= MAX_CODE_FAILS ? now + CODE_LOCKOUT_MS : 0;

  if (existing) {
    updateRowByIndex_(accessSheet, existing._rowIndex, {
      failCount: newFails,
      lockedUntil: lockedUntil,
      updatedAt: nowIso_(),
    });
  } else {
    appendRowObject_(accessSheet, {
      deviceKey: deviceKey,
      assessmentType: assessmentType,
      failCount: newFails,
      lockedUntil: lockedUntil,
      updatedAt: nowIso_(),
    });
  }

  if (lockedUntil > 0) {
    appendLog_('', '', '', assessmentType, '', 'wrong_code_lockout', 'Device locked after 3 failed code attempts: ' + deviceKey, '');
  }

  return {
    ok: true,
    verified: false,
    locked: lockedUntil > 0,
    lockedUntil: lockedUntil,
    remainingSec: lockedUntil > 0 ? Math.ceil(CODE_LOCKOUT_MS / 1000) : 0,
    remainingAttempts: Math.max(0, MAX_CODE_FAILS - newFails),
  };
}

function issueUnlockToken_(assessmentType, deviceKey) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  CacheService.getScriptCache().put(
    'unlock_' + token,
    JSON.stringify({ assessmentType: assessmentType, deviceKey: deviceKey, exp: Date.now() + UNLOCK_TOKEN_MS }),
    Math.floor(UNLOCK_TOKEN_MS / 1000)
  );
  return token;
}

function verifyUnlockToken_(token, assessmentType) {
  if (!token) return false;
  const raw = CacheService.getScriptCache().get('unlock_' + token);
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    return parsed.assessmentType === assessmentType && parsed.exp > Date.now();
  } catch (_) {
    return false;
  }
}

// ======================= STUDENT STATUS & START =======================

function handleCheckStudentStatus_(body) {
  const attemptId = String(body.attemptId || '').trim();
  const assessmentType = normalizeType_(body.assessmentType);
  const fullName = String(body.fullName || '').trim();
  const className = String(body.className || '').trim();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const rows = readTable_(sheet);

  let match = null;
  if (attemptId) {
    match = rows.find(function (r) { return r.attemptId === attemptId; });
  }
  if (!match && assessmentType && fullName && className) {
    const key = buildStudentKey_(fullName, className, assessmentType);
    match = findActiveOrLatestAttempt_(rows, key);
  }

  if (!match) {
    return { ok: true, exists: false, serverTime: nowIso_() };
  }

  return {
    ok: true,
    exists: true,
    attemptId: match.attemptId,
    assessmentType: match.assessmentType,
    variant: match.variant,
    status: match.status,
    violationReason: match.violationReason || '',
    finishedAt: match.finishedAt || '',
    serverTime: nowIso_(),
  };
}

function handleStartAttempt_(body) {
  const assessmentType = normalizeType_(body.assessmentType);
  const fullName = String(body.fullName || '').trim().replace(/\s+/g, ' ');
  const className = String(body.className || '').trim().replace(/\s+/g, ' ');
  const deviceId = String(body.deviceId || 'unknown').slice(0, 80);
  const userAgent = String(body.userAgent || '').slice(0, 240);
  const unlockToken = String(body.unlockToken || '');

  if (!assessmentType) {
    return { ok: false, error: 'INVALID_TYPE', message: 'Бағалау түрі қате.' };
  }

  const words = fullName.split(' ').filter(Boolean);
  if (words.length < 2) {
    return { ok: false, error: 'INVALID_NAME', message: 'Аты-жөні кемінде екі сөзден тұруы керек.' };
  }
  if (!className) {
    return { ok: false, error: 'INVALID_CLASS', message: 'Сыныпты міндетті түрде көрсетіңіз.' };
  }

  const s = getSettingsMap_();
  const isOpen = assessmentType === 'TJB' ? s.tjbOpen !== 'false' : s.bjbOpen !== 'false';
  if (!isOpen) {
    return { ok: false, error: 'ASSESSMENT_CLOSED', message: 'Бұл бағалау жұмысын мұғалім уақытша жапқан.' };
  }

  const props = PropertiesService.getScriptProperties();
  const codeRequired = assessmentType === 'TJB'
    ? (s.tjbAccessEnabled !== 'false' && Boolean(props.getProperty('TJB_ACCESS_HASH')))
    : (s.bjbAccessEnabled === 'true' && Boolean(props.getProperty('BJB_ACCESS_HASH')));

  if (codeRequired && !verifyUnlockToken_(unlockToken, assessmentType)) {
    return { ok: false, error: 'ACCESS_CODE_REQUIRED', message: 'Кіру коды расталмаған немесе мерзімі өткен.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const attemptsSheet = ss.getSheetByName(SHEETS.ATTEMPTS);
  const rows = readTable_(attemptsSheet);
  const studentKey = buildStudentKey_(fullName, className, assessmentType);
  const existing = findActiveOrLatestAttempt_(rows, studentKey);

  if (existing) {
    // If previously in_progress, lock it as violation (reopen / cross-browser attempt)
    if (existing.status === 'in_progress') {
      appendLog_(
        existing.attemptId, existing.fullName, existing.className,
        existing.assessmentType, existing.variant, 'cross_browser_or_reopen',
        'Attempted to start a new session while an active session already existed (device: ' + deviceId + ')',
        userAgent
      );
      finalizeAttemptRow_(attemptsSheet, existing, safeJsonParse_(existing.answersJson, {}), safeJsonParse_(existing.questionTimesJson, {}), 'violation', 'reopen_or_duplicate_login');
      return {
        ok: false,
        error: 'ATTEMPT_BLOCKED_VIOLATION',
        status: 'violation',
        attemptId: existing.attemptId,
        variant: existing.variant,
        message: 'Бұрын басталған тест анықталды. Ереже бойынша тест автоматты түрде аяқталды және бұғатталды.',
      };
    }

    return {
      ok: false,
      error: 'ALREADY_SUBMITTED',
      status: existing.status,
      attemptId: existing.attemptId,
      variant: existing.variant,
      finishedAt: existing.finishedAt,
      message: 'Сіз бұл бағалау жұмысын бұрын тапсырдыңыз. Қайта тапсыруға рұқсат жоқ.',
    };
  }

  // Assign variant 50/50 for TJB (alternating deterministically under script lock)
  let variant = 'I';
  if (assessmentType === 'TJB') {
    const counter = Number(s.tjbVariantCounter || 0);
    variant = (counter % 2 === 0) ? 'I' : 'II';
    setSetting_('tjbVariantCounter', String(counter + 1));
  }

  const questions = getQuestionsFor_(assessmentType, variant);
  const durationMin = Number(assessmentType === 'TJB' ? (s.tjbDurationMin || 40) : (s.bjbDurationMin || 25));
  const nowMs = Date.now();
  const startedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + durationMin * 60 * 1000).toISOString();
  const attemptId = (assessmentType + '-' + variant + '-' + Utilities.getUuid().slice(0, 8)).toUpperCase();
  const sessionToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const maxScore = sumMaxScore_(questions);

  appendRowObject_(attemptsSheet, {
    attemptId: attemptId,
    sessionToken: sessionToken,
    studentKey: studentKey,
    fullName: fullName,
    className: className,
    subject: s.subjectKk || 'Информатика',
    assessmentType: assessmentType,
    variant: variant,
    status: 'in_progress',
    answersJson: '{}',
    questionTimesJson: '{}',
    autoScoresJson: '{}',
    manualScoresJson: '{}',
    autoScore: 0,
    manualScore: 0,
    totalScore: 0,
    maxScore: maxScore,
    percentage: 0,
    grade: '',
    startedAt: startedAt,
    expiresAt: expiresAt,
    finishedAt: '',
    durationSec: 0,
    violationCount: 0,
    violationReason: '',
    lastHeartbeatAt: startedAt,
    userAgent: userAgent,
    unlockedAt: '',
    teacherComment: '',
  });

  appendLog_(attemptId, fullName, className, assessmentType, variant, 'attempt_started', 'Duration: ' + durationMin + ' min; device: ' + deviceId, userAgent);

  return {
    ok: true,
    attempt: {
      attemptId: attemptId,
      sessionToken: sessionToken,
      fullName: fullName,
      className: className,
      subject: s.subjectKk || 'Информатика',
      assessmentType: assessmentType,
      variant: variant,
      status: 'in_progress',
      startedAt: startedAt,
      expiresAt: expiresAt,
      durationMin: durationMin,
      maxScore: maxScore,
      violationCount: 0,
    },
    questions: questions.map(sanitizeQuestionForStudent_),
    serverTime: startedAt,
    serverTimeMs: nowMs,
  };
}

// ======================= SAVE / HEARTBEAT / ANTI-CHEAT =======================

function handleSaveAnswers_(body) {
  const attemptId = String(body.attemptId || '');
  const sessionToken = String(body.sessionToken || '');
  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const questionTimes = body.questionTimes && typeof body.questionTimes === 'object' ? body.questionTimes : {};

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row || row.sessionToken !== sessionToken) {
    return { ok: false, error: 'INVALID_SESSION', message: 'Сессия табылмады.' };
  }

  if (row.status !== 'in_progress') {
    return { ok: true, saved: false, status: row.status, violationReason: row.violationReason, serverTime: nowIso_() };
  }

  const nowMs = Date.now();
  const expiresMs = new Date(row.expiresAt).getTime();
  const mergedAnswers = mergeObjects_(safeJsonParse_(row.answersJson, {}), answers);
  const mergedTimes = mergeObjects_(safeJsonParse_(row.questionTimesJson, {}), questionTimes);

  if (nowMs >= expiresMs) {
    const result = finalizeAttemptRow_(sheet, row, mergedAnswers, mergedTimes, 'auto_submitted', 'time_expired');
    return { ok: true, saved: true, status: result.status, expired: true, serverTime: nowIso_() };
  }

  updateRowByIndex_(sheet, row._rowIndex, {
    answersJson: JSON.stringify(mergedAnswers),
    questionTimesJson: JSON.stringify(mergedTimes),
    lastHeartbeatAt: new Date(nowMs).toISOString(),
  });

  return {
    ok: true,
    saved: true,
    savedAt: new Date(nowMs).toISOString(),
    serverTime: new Date(nowMs).toISOString(),
    serverTimeMs: nowMs,
    status: 'in_progress',
  };
}

function handleHeartbeat_(body) {
  const res = handleSaveAnswers_(body);
  if (!res.ok) return res;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, String(body.attemptId || ''));
  return {
    ok: true,
    saved: Boolean(res.saved),
    status: row ? row.status : res.status,
    violationCount: row ? Number(row.violationCount || 0) : 0,
    violationReason: row ? String(row.violationReason || '') : '',
    serverTime: nowIso_(),
    serverTimeMs: Date.now(),
    expiresAt: row ? row.expiresAt : '',
  };
}

function handleLogViolation_(body) {
  const attemptId = String(body.attemptId || '');
  const sessionToken = String(body.sessionToken || '');
  const eventType = String(body.eventType || 'tab_switch').slice(0, 60);
  const details = String(body.details || '').slice(0, 300);
  const userAgent = String(body.userAgent || '').slice(0, 240);
  const forceFinish = Boolean(body.forceFinish);

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row || row.sessionToken !== sessionToken) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  const incomingAnswers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const incomingTimes = body.questionTimes && typeof body.questionTimes === 'object' ? body.questionTimes : {};
  const mergedAnswers = mergeObjects_(safeJsonParse_(row.answersJson, {}), incomingAnswers);
  const mergedTimes = mergeObjects_(safeJsonParse_(row.questionTimesJson, {}), incomingTimes);

  if (row.status !== 'in_progress') {
    return {
      ok: true,
      alreadyFinished: true,
      status: row.status,
      violationCount: Number(row.violationCount || 0),
      violationReason: row.violationReason || '',
    };
  }

  const newViolationCount = Number(row.violationCount || 0) + 1;
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, eventType, details, userAgent);

  const shouldFinish = forceFinish || newViolationCount >= 2 || eventType === 'page_reload' || eventType === 'browser_reopen';

  if (shouldFinish) {
    updateRowByIndex_(sheet, row._rowIndex, { violationCount: newViolationCount });
    row.violationCount = newViolationCount;
    const finalized = finalizeAttemptRow_(sheet, row, mergedAnswers, mergedTimes, 'violation', eventType);
    return {
      ok: true,
      finished: true,
      violationCount: newViolationCount,
      status: finalized.status,
      violationReason: eventType,
      summary: buildStudentSummary_(finalized),
      serverTime: nowIso_(),
    };
  }

  updateRowByIndex_(sheet, row._rowIndex, {
    violationCount: newViolationCount,
    answersJson: JSON.stringify(mergedAnswers),
    questionTimesJson: JSON.stringify(mergedTimes),
    lastHeartbeatAt: nowIso_(),
  });

  return {
    ok: true,
    finished: false,
    warning: true,
    violationCount: newViolationCount,
    status: 'in_progress',
    serverTime: nowIso_(),
  };
}

// ======================= SUBMIT & GRADING =======================

function handleSubmitAttempt_(body) {
  const attemptId = String(body.attemptId || '');
  const sessionToken = String(body.sessionToken || '');
  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const questionTimes = body.questionTimes && typeof body.questionTimes === 'object' ? body.questionTimes : {};
  const submitReason = String(body.submitReason || 'manual');

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row || row.sessionToken !== sessionToken) {
    return { ok: false, error: 'INVALID_SESSION', message: 'Сессия табылмады.' };
  }

  if (row.status !== 'in_progress') {
    return {
      ok: true,
      alreadySubmitted: true,
      summary: buildStudentSummary_(row),
      serverTime: nowIso_(),
    };
  }

  const mergedAnswers = mergeObjects_(safeJsonParse_(row.answersJson, {}), answers);
  const mergedTimes = mergeObjects_(safeJsonParse_(row.questionTimesJson, {}), questionTimes);
  let targetStatus = 'completed';
  if (submitReason === 'time_expired') targetStatus = 'auto_submitted';
  if (submitReason === 'violation') targetStatus = 'violation';

  const finalized = finalizeAttemptRow_(sheet, row, mergedAnswers, mergedTimes, targetStatus, submitReason === 'manual' ? '' : submitReason);
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'submitted_' + targetStatus, 'Reason: ' + submitReason, '');

  return {
    ok: true,
    alreadySubmitted: false,
    summary: buildStudentSummary_(finalized),
    serverTime: nowIso_(),
  };
}

function finalizeAttemptRow_(sheet, row, answers, questionTimes, requestedStatus, reason) {
  const questions = getQuestionsFor_(row.assessmentType, row.variant);
  const existingManual = safeJsonParse_(row.manualScoresJson, {});
  const autoScores = {};
  let autoTotal = 0;
  let hasManualPending = false;
  let maxScore = 0;

  questions.forEach(function (q) {
    const pts = Number(q.points || 0);
    maxScore += pts;
    const ans = answers[q.id];
    if (q.manualReview) {
      if (existingManual[q.id] === undefined || existingManual[q.id] === null || existingManual[q.id] === '') {
        hasManualPending = true;
      }
      return;
    }
    const earned = gradeObjectiveQuestion_(q, ans);
    autoScores[q.id] = earned;
    autoTotal += earned;
  });

  const manualTotal = Object.keys(existingManual).reduce(function (acc, k) {
    const v = Number(existingManual[k]);
    return acc + (isNaN(v) ? 0 : v);
  }, 0);

  const totalScore = Math.min(maxScore, autoTotal + manualTotal);
  const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;
  const grade = calcGrade_(percentage);

  const finishedMs = Date.now();
  const startedMs = new Date(row.startedAt).getTime();
  const durationSec = Math.max(0, Math.round((finishedMs - startedMs) / 1000));

  let finalStatus = requestedStatus;
  if (requestedStatus === 'completed' && hasManualPending) {
    finalStatus = 'pending_review';
  } else if (requestedStatus === 'auto_submitted' && hasManualPending) {
    finalStatus = 'pending_review';
  }

  const updates = {
    status: finalStatus,
    answersJson: JSON.stringify(answers),
    questionTimesJson: JSON.stringify(questionTimes),
    autoScoresJson: JSON.stringify(autoScores),
    autoScore: autoTotal,
    manualScore: manualTotal,
    totalScore: totalScore,
    maxScore: maxScore,
    percentage: percentage,
    grade: grade,
    finishedAt: new Date(finishedMs).toISOString(),
    durationSec: durationSec,
    violationReason: reason || row.violationReason || '',
    lastHeartbeatAt: new Date(finishedMs).toISOString(),
  };

  updateRowByIndex_(sheet, row._rowIndex, updates);
  return mergeObjects_(row, updates);
}

function gradeObjectiveQuestion_(q, ans) {
  if (ans === undefined || ans === null) return 0;
  const pts = Number(q.points || 0);
  const correct = q.correctAnswer;

  if (q.type === 'single') {
    return Number(ans) === Number(correct) ? pts : 0;
  }

  if (q.type === 'multiple') {
    if (!Array.isArray(ans) || !Array.isArray(correct)) return 0;
    const normA = ans.map(Number).sort().join(',');
    const normC = correct.map(Number).sort().join(',');
    return normA === normC ? pts : 0;
  }

  if (q.type === 'short_text' || q.type === 'code_output') {
    const clean = function (v) {
      return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/['"`]/g, '');
    };
    const studentClean = clean(ans);
    if (!studentClean) return 0;
    const accepted = Array.isArray(correct) ? correct : [correct];
    for (var i = 0; i < accepted.length; i++) {
      if (studentClean === clean(accepted[i])) return pts;
    }
    return 0;
  }

  return 0;
}

function buildStudentSummary_(row) {
  const s = getSettingsMap_();
  const showScore = s.showScoreToStudent !== 'false';
  const showAnswers = s.showAnswersToStudent === 'true';

  const summary = {
    attemptId: row.attemptId,
    fullName: row.fullName,
    className: row.className,
    assessmentType: row.assessmentType,
    variant: row.variant,
    status: row.status,
    violationReason: row.violationReason || '',
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    durationSec: Number(row.durationSec || 0),
    showScore: showScore,
    showAnswers: showAnswers,
  };

  if (showScore) {
    summary.autoScore = Number(row.autoScore || 0);
    summary.manualScore = Number(row.manualScore || 0);
    summary.totalScore = Number(row.totalScore || 0);
    summary.maxScore = Number(row.maxScore || 0);
    summary.percentage = Number(row.percentage || 0);
    summary.grade = row.grade || '';
  }

  if (showAnswers) {
    const questions = getQuestionsFor_(row.assessmentType, row.variant);
    const answers = safeJsonParse_(row.answersJson, {});
    const autoScores = safeJsonParse_(row.autoScoresJson, {});
    const manualScores = safeJsonParse_(row.manualScoresJson, {});
    summary.review = questions.map(function (q) {
      return {
        id: q.id,
        promptKk: q.promptKk,
        promptRu: q.promptRu,
        studentAnswer: answers[q.id],
        correctAnswer: q.correctAnswer,
        explanationKk: q.explanationKk,
        explanationRu: q.explanationRu,
        points: q.points,
        earned: q.manualReview ? manualScores[q.id] : autoScores[q.id],
        manualReview: q.manualReview,
      };
    });
  }

  return summary;
}

// ======================= TEACHER ADMIN PANEL =======================

function handleAdminLogin_(body) {
  const code = String(body.code || '').trim();
  const props = PropertiesService.getScriptProperties();
  const storedHash = props.getProperty('ADMIN_CODE_HASH');

  if (!storedHash) {
    return {
      ok: false,
      error: 'ADMIN_NOT_CONFIGURED',
      message: 'Мұғалім коды әлі орнатылмаған. Google Apps Script ішінде setAdminCode("...") функциясын іске қосыңыз.',
    };
  }

  // Rate limit admin login attempts via CacheService
  const cache = CacheService.getScriptCache();
  const failKey = 'admin_fail_' + String(body.deviceId || 'global').slice(0, 40);
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) {
    return {
      ok: false,
      error: 'ADMIN_LOCKED',
      message: 'Тым көп қате әрекет. 10 минуттан кейін қайталап көріңіз.',
    };
  }

  if (hashSecret_(code) !== storedHash) {
    cache.put(failKey, String(fails + 1), 600);
    return {
      ok: false,
      error: 'INVALID_ADMIN_CODE',
      message: 'Мұғалімнің құпия коды қате.',
      remainingAttempts: Math.max(0, 5 - (fails + 1)),
    };
  }

  cache.remove(failKey);
  const token = 'ADM-' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const nowMs = Date.now();
  const expMs = nowMs + ADMIN_SESSION_MS;
  const sessionSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ADMIN_SESSIONS);
  appendRowObject_(sessionSheet, {
    token: token,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expMs).toISOString(),
  });

  return {
    ok: true,
    adminToken: token,
    expiresAt: new Date(expMs).toISOString(),
    serverTime: new Date(nowMs).toISOString(),
  };
}

function handleAdminLogout_(body) {
  const token = String(body.adminToken || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ADMIN_SESSIONS);
  const rows = readTable_(sheet);
  const match = rows.find(function (r) { return r.token === token; });
  if (match) {
    sheet.deleteRow(match._rowIndex);
  }
  return { ok: true };
}

function requireAdmin_(token) {
  if (!token) throw new Error('UNAUTHORIZED');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ADMIN_SESSIONS);
  const rows = readTable_(sheet);
  const match = rows.find(function (r) { return r.token === String(token); });
  if (!match) throw new Error('UNAUTHORIZED');
  if (new Date(match.expiresAt).getTime() <= Date.now()) {
    sheet.deleteRow(match._rowIndex);
    throw new Error('SESSION_EXPIRED');
  }
  return true;
}

function handleAdminGetDashboard_(body) {
  requireAdmin_(body.adminToken);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const attempts = readTable_(ss.getSheetByName(SHEETS.ATTEMPTS)).map(function (r) {
    const obj = cloneWithoutMeta_(r);
    delete obj.sessionToken;
    obj.answers = safeJsonParse_(r.answersJson, {});
    obj.questionTimes = safeJsonParse_(r.questionTimesJson, {});
    obj.autoScores = safeJsonParse_(r.autoScoresJson, {});
    obj.manualScores = safeJsonParse_(r.manualScoresJson, {});
    obj.autoScore = Number(r.autoScore || 0);
    obj.manualScore = Number(r.manualScore || 0);
    obj.totalScore = Number(r.totalScore || 0);
    obj.maxScore = Number(r.maxScore || 0);
    obj.percentage = Number(r.percentage || 0);
    obj.durationSec = Number(r.durationSec || 0);
    obj.violationCount = Number(r.violationCount || 0);
    return obj;
  });

  const logs = readTable_(ss.getSheetByName(SHEETS.LOGS)).map(cloneWithoutMeta_).reverse().slice(0, 500);
  const questions = getAllQuestions_();
  const config = getPublicConfig_();

  const stats = {
    totalAttempts: attempts.length,
    completed: attempts.filter(function (a) { return a.status === 'completed'; }).length,
    pendingReview: attempts.filter(function (a) { return a.status === 'pending_review'; }).length,
    violations: attempts.filter(function (a) { return a.status === 'violation'; }).length,
    inProgress: attempts.filter(function (a) { return a.status === 'in_progress'; }).length,
    autoSubmitted: attempts.filter(function (a) { return a.status === 'auto_submitted'; }).length,
    avgPercentage: attempts.length > 0
      ? Math.round(attempts.reduce(function (s, a) { return s + a.percentage; }, 0) / attempts.length * 10) / 10
      : 0,
  };

  return {
    ok: true,
    attempts: attempts,
    logs: logs,
    questions: questions,
    settings: config,
    stats: stats,
    serverTime: nowIso_(),
  };
}

function handleAdminGetAttemptDetail_(body) {
  requireAdmin_(body.adminToken);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, String(body.attemptId || ''));
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  const attempt = cloneWithoutMeta_(row);
  delete attempt.sessionToken;
  attempt.answers = safeJsonParse_(row.answersJson, {});
  attempt.questionTimes = safeJsonParse_(row.questionTimesJson, {});
  attempt.autoScores = safeJsonParse_(row.autoScoresJson, {});
  attempt.manualScores = safeJsonParse_(row.manualScoresJson, {});

  const questions = getQuestionsFor_(row.assessmentType, row.variant);
  const logs = readTable_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.LOGS))
    .filter(function (l) { return l.attemptId === row.attemptId; })
    .map(cloneWithoutMeta_);

  return { ok: true, attempt: attempt, questions: questions, logs: logs };
}

function handleAdminGradeAttempt_(body) {
  requireAdmin_(body.adminToken);
  const attemptId = String(body.attemptId || '');
  const manualScores = body.manualScores && typeof body.manualScores === 'object' ? body.manualScores : {};
  const teacherComment = String(body.teacherComment || '').slice(0, 1000);

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };

  const questions = getQuestionsFor_(row.assessmentType, row.variant);
  const autoScores = safeJsonParse_(row.autoScoresJson, {});
  let autoTotal = 0;
  let manualTotal = 0;
  let maxScore = 0;
  let stillPending = false;
  const cleanManual = {};

  questions.forEach(function (q) {
    const pts = Number(q.points || 0);
    maxScore += pts;
    if (q.manualReview) {
      const val = manualScores[q.id];
      if (val !== undefined && val !== null && val !== '') {
        const clamped = Math.max(0, Math.min(pts, Number(val)));
        cleanManual[q.id] = clamped;
        manualTotal += clamped;
      } else {
        stillPending = true;
      }
    } else {
      const autoVal = Number(autoScores[q.id] || 0);
      autoTotal += autoVal;
    }
  });

  const totalScore = Math.min(maxScore, autoTotal + manualTotal);
  const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;
  const grade = calcGrade_(percentage);
  let newStatus = row.status;
  if (row.status === 'pending_review' && !stillPending) {
    newStatus = 'completed';
  }

  const updates = {
    manualScoresJson: JSON.stringify(cleanManual),
    autoScore: autoTotal,
    manualScore: manualTotal,
    totalScore: totalScore,
    maxScore: maxScore,
    percentage: percentage,
    grade: grade,
    status: newStatus,
    teacherComment: teacherComment,
  };
  updateRowByIndex_(sheet, row._rowIndex, updates);
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'teacher_graded', 'Total: ' + totalScore + '/' + maxScore, '');

  return { ok: true, updates: updates, serverTime: nowIso_() };
}

function handleAdminUnlockAttempt_(body) {
  requireAdmin_(body.adminToken);
  const attemptId = String(body.attemptId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };

  // Mark studentKey as archived so the student can legitimately start a fresh attempt
  const archivedKey = row.studentKey + '|unlocked_' + Date.now();
  updateRowByIndex_(sheet, row._rowIndex, {
    studentKey: archivedKey,
    unlockedAt: nowIso_(),
  });
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'teacher_unlocked', 'Student unlocked to allow retake', '');

  return { ok: true, serverTime: nowIso_() };
}

function handleAdminDeleteAttempt_(body) {
  requireAdmin_(body.adminToken);
  const attemptId = String(body.attemptId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(row._rowIndex);
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'teacher_deleted', 'Attempt removed by teacher', '');
  return { ok: true, serverTime: nowIso_() };
}

function handleAdminUpdateSettings_(body) {
  requireAdmin_(body.adminToken);
  const s = body.settings || {};
  const allowedKeys = [
    'bjbOpen', 'tjbOpen', 'bjbDurationMin', 'tjbDurationMin',
    'bjbAccessEnabled', 'tjbAccessEnabled', 'showScoreToStudent',
    'showAnswersToStudent', 'grade5Min', 'grade4Min', 'grade3Min',
    'platformTitle',
  ];

  allowedKeys.forEach(function (k) {
    if (s[k] !== undefined && s[k] !== null) {
      setSetting_(k, String(s[k]));
    }
  });

  const props = PropertiesService.getScriptProperties();
  if (s.newTjbAccessCode && String(s.newTjbAccessCode).trim().length >= 3) {
    props.setProperty('TJB_ACCESS_HASH', hashSecret_(String(s.newTjbAccessCode).trim()));
    setSetting_('tjbAccessEnabled', 'true');
  }
  if (s.newBjbAccessCode !== undefined) {
    const cleaned = String(s.newBjbAccessCode).trim();
    if (cleaned.length >= 3) {
      props.setProperty('BJB_ACCESS_HASH', hashSecret_(cleaned));
      setSetting_('bjbAccessEnabled', 'true');
    } else if (s.disableBjbCode === true) {
      props.deleteProperty('BJB_ACCESS_HASH');
      setSetting_('bjbAccessEnabled', 'false');
    }
  }
  if (s.newAdminCode && String(s.newAdminCode).trim().length >= 4) {
    props.setProperty('ADMIN_CODE_HASH', hashSecret_(String(s.newAdminCode).trim()));
  }

  return { ok: true, settings: getPublicConfig_(), serverTime: nowIso_() };
}

function handleAdminSaveQuestion_(body) {
  requireAdmin_(body.adminToken);
  const q = body.question;
  if (!q || !q.id) return { ok: false, error: 'INVALID_QUESTION' };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === q.id; });

  const record = {
    id: String(q.id),
    assessmentType: normalizeType_(q.assessmentType) || 'TJB',
    variant: String(q.variant || 'I'),
    order: Number(q.order || 1),
    type: String(q.type || 'single'),
    topicKk: String(q.topicKk || ''),
    topicRu: String(q.topicRu || ''),
    promptKk: String(q.promptKk || ''),
    promptRu: String(q.promptRu || ''),
    codeSnippet: String(q.codeSnippet || ''),
    optionsJsonKk: JSON.stringify(Array.isArray(q.optionsKk) ? q.optionsKk : []),
    optionsJsonRu: JSON.stringify(Array.isArray(q.optionsRu) ? q.optionsRu : []),
    correctAnswerJson: JSON.stringify(q.correctAnswer !== undefined ? q.correctAnswer : ''),
    points: Number(q.points || 1),
    manualReview: q.manualReview ? 'true' : 'false',
    explanationKk: String(q.explanationKk || ''),
    explanationRu: String(q.explanationRu || ''),
    placeholderKk: String(q.placeholderKk || ''),
    placeholderRu: String(q.placeholderRu || ''),
  };

  if (existing) {
    updateRowByIndex_(sheet, existing._rowIndex, record);
  } else {
    appendRowObject_(sheet, record);
  }

  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

function handleAdminDeleteQuestion_(body) {
  requireAdmin_(body.adminToken);
  const id = String(body.questionId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === id; });
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(existing._rowIndex);
  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

function handleAdminResetQuestions_(body) {
  requireAdmin_(body.adminToken);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  if (sheet.getLastRow() > 1) {
    sheet.deleteRows(2, sheet.getLastRow() - 1);
  }
  seedDefaultQuestions_();
  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

// ======================= QUESTIONS HELPERS =======================

function getAllQuestions_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  return readTable_(sheet).map(parseQuestionRow_).sort(function (a, b) {
    if (a.assessmentType !== b.assessmentType) return a.assessmentType.localeCompare(b.assessmentType);
    if (a.variant !== b.variant) return a.variant.localeCompare(b.variant);
    return a.order - b.order;
  });
}

function getQuestionsFor_(assessmentType, variant) {
  return getAllQuestions_().filter(function (q) {
    return q.assessmentType === assessmentType && q.variant === variant;
  });
}

function parseQuestionRow_(r) {
  return {
    id: r.id,
    assessmentType: r.assessmentType,
    variant: r.variant,
    order: Number(r.order || 0),
    type: r.type,
    topicKk: r.topicKk || '',
    topicRu: r.topicRu || '',
    promptKk: r.promptKk || '',
    promptRu: r.promptRu || '',
    codeSnippet: r.codeSnippet || '',
    optionsKk: safeJsonParse_(r.optionsJsonKk, []),
    optionsRu: safeJsonParse_(r.optionsJsonRu, []),
    correctAnswer: safeJsonParse_(r.correctAnswerJson, ''),
    points: Number(r.points || 0),
    manualReview: String(r.manualReview) === 'true',
    explanationKk: r.explanationKk || '',
    explanationRu: r.explanationRu || '',
    placeholderKk: r.placeholderKk || '',
    placeholderRu: r.placeholderRu || '',
  };
}

function sanitizeQuestionForStudent_(q) {
  return {
    id: q.id,
    assessmentType: q.assessmentType,
    variant: q.variant,
    order: q.order,
    type: q.type,
    topicKk: q.topicKk,
    topicRu: q.topicRu,
    promptKk: q.promptKk,
    promptRu: q.promptRu,
    codeSnippet: q.codeSnippet,
    optionsKk: q.optionsKk,
    optionsRu: q.optionsRu,
    points: q.points,
    manualReview: q.manualReview,
    placeholderKk: q.placeholderKk,
    placeholderRu: q.placeholderRu,
  };
}

function sumMaxScore_(questions) {
  return questions.reduce(function (s, q) { return s + Number(q.points || 0); }, 0);
}

// ======================= DEFAULT QUESTION BANK (KZ / RU) =======================

function seedDefaultQuestions_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const bank = getDefaultQuestionsBank_();
  bank.forEach(function (q) {
    appendRowObject_(sheet, {
      id: q.id,
      assessmentType: q.assessmentType,
      variant: q.variant,
      order: q.order,
      type: q.type,
      topicKk: q.topicKk,
      topicRu: q.topicRu,
      promptKk: q.promptKk,
      promptRu: q.promptRu,
      codeSnippet: q.codeSnippet || '',
      optionsJsonKk: JSON.stringify(q.optionsKk || []),
      optionsJsonRu: JSON.stringify(q.optionsRu || []),
      correctAnswerJson: JSON.stringify(q.correctAnswer),
      points: q.points,
      manualReview: q.manualReview ? 'true' : 'false',
      explanationKk: q.explanationKk || '',
      explanationRu: q.explanationRu || '',
      placeholderKk: q.placeholderKk || '',
      placeholderRu: q.placeholderRu || '',
    });
  });
}

function getDefaultQuestionsBank_() {
  return [
    // ==================== БЖБ (6 тапсырма = 15 балл) ====================
    {
      id: 'BJB-I-Q1', assessmentType: 'BJB', variant: 'I', order: 1, type: 'single',
      topicKk: 'Рекурсия', topicRu: 'Рекурсия',
      promptKk: 'Рекурсивті функцияның шексіз қайталанбауын қамтамасыз ететін міндетті шарт қалай аталады?',
      promptRu: 'Как называется обязательное условие, предотвращающее бесконечный вызов рекурсивной функции?',
      optionsKk: ['Базалық жағдай (Base case)', 'Цикл санағышы', 'Глобалды айнымалы', 'Сұрыптау кілті'],
      optionsRu: ['Базовый случай (Base case)', 'Счётчик цикла', 'Глобальная переменная', 'Ключ сортировки'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Базалық жағдай рекурсияны тоқтату нүктесі болып табылады.',
      explanationRu: 'Базовый случай определяет условие остановки рекурсии.',
    },
    {
      id: 'BJB-I-Q2', assessmentType: 'BJB', variant: 'I', order: 2, type: 'single',
      topicKk: 'Сұрыптау алгоритмдері', topicRu: 'Алгоритмы сортировки',
      promptKk: 'Көршілес элементтерді салыстырып, орындарын ауыстыратын сұрыптау алгоритмі қайсы?',
      promptRu: 'Какой алгоритм сортировки последовательно сравнивает и меняет местами соседние элементы?',
      optionsKk: ['Көпіршікті сұрыптау (Bubble sort)', 'Екілік іздеу', 'Графта іздеу (DFS)', 'Хэш-кесте'],
      optionsRu: ['Пузырьковая сортировка (Bubble sort)', 'Бинарный поиск', 'Поиск в глубину (DFS)', 'Хэш-таблица'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Көпіршікті сұрыптау әр өтуде көршілес жұптарды салыстырады.',
      explanationRu: 'Пузырьковая сортировка на каждом проходе сравнивает соседние пары.',
    },
    {
      id: 'BJB-I-Q3', assessmentType: 'BJB', variant: 'I', order: 3, type: 'multiple',
      topicKk: 'Python', topicRu: 'Язык Python',
      promptKk: 'Python тіліндегі тізімді (list) сұрыптауға қатысты ДҰРЫС тұжырымдарды белгілеңіз:',
      promptRu: 'Выберите ВЕРНЫЕ утверждения о сортировке списков (list) в Python:',
      optionsKk: [
        'arr.sort() тізімнің өзін сол орнында сұрыптайды',
        'sorted(arr) жаңа сұрыпталған тізім қайтарады',
        'reverse=True параметрі кему ретімен сұрыптайды',
        'sort() тек жолдарды сұрыптай алады',
      ],
      optionsRu: [
        'arr.sort() сортирует сам список на месте',
        'sorted(arr) возвращает новый отсортированный список',
        'Параметр reverse=True сортирует по убыванию',
        'sort() умеет сортировать только строки',
      ],
      correctAnswer: [0, 1, 2], points: 3, manualReview: false,
      explanationKk: 'sort() орнында өзгертеді, sorted() жаңа тізім береді, reverse=True кему ретімен сұрыптайды.',
      explanationRu: 'sort() изменяет список на месте, sorted() возвращает новый, reverse=True задаёт убывание.',
    },
    {
      id: 'BJB-I-Q4', assessmentType: 'BJB', variant: 'I', order: 4, type: 'code_output',
      topicKk: 'Рекурсия / Python', topicRu: 'Рекурсия / Python',
      promptKk: 'Төмендегі Python кодының экранға шығаратын нәтижесін жазыңыз (тек сан):',
      promptRu: 'Запишите результат, который выведет на экран следующий код Python (только число):',
      codeSnippet: 'def f(n):\n    if n <= 1:\n        return 1\n    return n + f(n - 1)\n\nprint(f(4))',
      correctAnswer: ['10'], points: 2, manualReview: false,
      explanationKk: 'f(4) = 4 + 3 + 2 + 1 = 10.',
      explanationRu: 'f(4) = 4 + 3 + 2 + 1 = 10.',
      placeholderKk: 'Мысалы: 10', placeholderRu: 'Например: 10',
    },
    {
      id: 'BJB-I-Q5', assessmentType: 'BJB', variant: 'I', order: 5, type: 'open_explanation',
      topicKk: 'Алгоритмдер', topicRu: 'Алгоритмы',
      promptKk: 'Рекурсия мен цикл (for/while) арасындағы негізгі айырмашылықты және қай жағдайда рекурсия тиімді екенін қысқаша түсіндіріңіз.',
      promptRu: 'Кратко объясните основное различие между рекурсией и циклом (for/while) и в каких случаях рекурсия удобнее.',
      correctAnswer: '', points: 3, manualReview: true,
      placeholderKk: 'Түсіндірмеңізді осында жазыңыз...', placeholderRu: 'Напишите ваше объяснение здесь...',
    },
    {
      id: 'BJB-I-Q6', assessmentType: 'BJB', variant: 'I', order: 6, type: 'code_write',
      topicKk: 'Python практика', topicRu: 'Практика Python',
      promptKk: 'Берілген оң бүтін n санының факториалын (n!) рекурсия арқылы есептейтін factorial(n) функциясын Python тілінде жазыңыз.',
      promptRu: 'Напишите на Python рекурсивную функцию factorial(n) для вычисления факториала целого неотрицательного числа n.',
      correctAnswer: '', points: 3, manualReview: true,
      placeholderKk: 'def factorial(n):\n    ...', placeholderRu: 'def factorial(n):\n    ...',
    },

    // ==================== ТЖБ — I НҰСҚА (10 тапсырма = 30 балл) ====================
    {
      id: 'TJB-I-Q1', assessmentType: 'TJB', variant: 'I', order: 1, type: 'single',
      topicKk: 'Рекурсия', topicRu: 'Рекурсия',
      promptKk: 'Егер рекурсивті функцияда базалық жағдай (Base case) көрсетілмесе, Python тілінде қандай қате туындайды?',
      promptRu: 'Какая ошибка возникает в Python, если в рекурсивной функции отсутствует базовый случай?',
      optionsKk: ['RecursionError', 'ZeroDivisionError', 'KeyError', 'SyntaxError'],
      optionsRu: ['RecursionError', 'ZeroDivisionError', 'KeyError', 'SyntaxError'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Шақыру стегі толып кеткенде Python RecursionError қатесін береді.',
      explanationRu: 'При переполнении стека вызовов Python выбрасывает RecursionError.',
    },
    {
      id: 'TJB-I-Q2', assessmentType: 'TJB', variant: 'I', order: 2, type: 'single',
      topicKk: 'Сұрыптау алгоритмдері', topicRu: 'Алгоритмы сортировки',
      promptKk: '[7, 2, 5, 1] тізімін өсу ретімен көпіршікті сұрыптау (Bubble sort) арқылы БІРІНШІ толық өткеннен кейін тізім қандай күйде болады?',
      promptRu: 'Каким станет список [7, 2, 5, 1] после ПЕРВОГО полного прохода пузырьковой сортировки по возрастанию?',
      optionsKk: ['[2, 5, 1, 7]', '[1, 2, 5, 7]', '[2, 1, 5, 7]', '[7, 5, 2, 1]'],
      optionsRu: ['[2, 5, 1, 7]', '[1, 2, 5, 7]', '[2, 1, 5, 7]', '[7, 5, 2, 1]'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Бірінші өтуде ең үлкен элемент 7 соңына жылжиды: (7,2)->(2,7), (7,5)->(5,7), (7,1)->(1,7).',
      explanationRu: 'За первый проход максимум 7 перемещается в конец: [2, 5, 1, 7].',
    },
    {
      id: 'TJB-I-Q3', assessmentType: 'TJB', variant: 'I', order: 3, type: 'multiple',
      topicKk: 'Сұрыптау алгоритмдері', topicRu: 'Алгоритмы сортировки',
      promptKk: 'Қай сұрыптау алгоритмдерінің орташа уақыттық күрделілігі O(n log n) болып табылады? (Бірнеше жауап)',
      promptRu: 'Какие алгоритмы сортировки имеют среднюю временную сложность O(n log n)? (Несколько ответов)',
      optionsKk: ['Біріктіру арқылы сұрыптау (Merge Sort)', 'Жылдам сұрыптау (Quick Sort)', 'Көпіршікті сұрыптау (Bubble Sort)', 'Таңдау арқылы сұрыптау (Selection Sort)'],
      optionsRu: ['Сортировка слиянием (Merge Sort)', 'Быстрая сортировка (Quick Sort)', 'Пузырьковая сортировка (Bubble Sort)', 'Сортировка выбором (Selection Sort)'],
      correctAnswer: [0, 1], points: 3, manualReview: false,
      explanationKk: 'Merge Sort және Quick Sort орташа жағдайда O(n log n) күрделілікке ие.',
      explanationRu: 'Merge Sort и Quick Sort в среднем работают за O(n log n).',
    },
    {
      id: 'TJB-I-Q4', assessmentType: 'TJB', variant: 'I', order: 4, type: 'single',
      topicKk: 'Рекурсия стегі', topicRu: 'Стек вызовов',
      promptKk: 'Рекурсивті функция шақыруларын сақтау үшін қандай деректер құрылымы қолданылады?',
      promptRu: 'Какая структура данных используется для хранения вызовов рекурсивной функции?',
      optionsKk: ['Стек (LIFO)', 'Кезек (FIFO)', 'Байланысқан ағаш', 'Жиын (Set)'],
      optionsRu: ['Стек (LIFO)', 'Очередь (FIFO)', 'Связанное дерево', 'Множество (Set)'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Шақыру стегі LIFO (Last In, First Out) қағидасымен жұмыс істейді.',
      explanationRu: 'Стек вызовов работает по принципу LIFO (последним пришёл — первым вышел).',
    },
    {
      id: 'TJB-I-Q5', assessmentType: 'TJB', variant: 'I', order: 5, type: 'single',
      topicKk: 'Python кодын талдау', topicRu: 'Анализ кода Python',
      promptKk: 'Төмендегі функция нені есептейді?',
      promptRu: 'Что вычисляет данная рекурсивная функция?',
      codeSnippet: 'def mystery(a, b):\n    if b == 0:\n        return 1\n    return a * mystery(a, b - 1)',
      optionsKk: ['a санының b дәрежесін (a^b)', 'a мен b сандарының көбейтіндісін', 'a мен b сандарының қосындысын', 'b санының факториалын'],
      optionsRu: ['Степень числа a^b', 'Произведение чисел a и b', 'Сумму чисел a и b', 'Факториал числа b'],
      correctAnswer: 0, points: 3, manualReview: false,
      explanationKk: 'Функция a санын b рет өзіне-өзі көбейтеді: a^b.',
      explanationRu: 'Функция умножает a само на себя b раз: a^b.',
    },
    {
      id: 'TJB-I-Q6', assessmentType: 'TJB', variant: 'I', order: 6, type: 'code_output',
      topicKk: 'Кодтың нәтижесі', topicRu: 'Вывод программы',
      promptKk: 'Төмендегі Python коды орындалғанда экранға не шығады? (тек сан)',
      promptRu: 'Какое число выведет следующий код на Python?',
      codeSnippet: 'def calc(n):\n    if n == 0:\n        return 0\n    return (n % 10) + calc(n // 10)\n\nprint(calc(247))',
      correctAnswer: ['13'], points: 3, manualReview: false,
      explanationKk: 'Цифрлар қосындысы: 7 + 4 + 2 = 13.',
      explanationRu: 'Сумма цифр числа 247: 7 + 4 + 2 = 13.',
      placeholderKk: 'Жауапты жазыңыз', placeholderRu: 'Введите число',
    },
    {
      id: 'TJB-I-Q7', assessmentType: 'TJB', variant: 'I', order: 7, type: 'short_text',
      topicKk: 'Практикалық есеп', topicRu: 'Практическая задача',
      promptKk: 'Ұзындығы n = 5 элементтен тұратын тізімге көпіршікті сұрыптау (оңтайландырылмаған) жүргізілгенде ең көп дегенде неше жұп салыстыру орындалады? Формула: n * (n - 1) / 2',
      promptRu: 'Сколько сравнений пар выполнит классическая пузырьковая сортировка для списка длиной n = 5? Формула: n * (n - 1) / 2',
      correctAnswer: ['10'], points: 3, manualReview: false,
      explanationKk: '5 * 4 / 2 = 10 салыстыру.',
      explanationRu: '5 * 4 / 2 = 10 сравнений.',
      placeholderKk: 'Санды енгізіңіз', placeholderRu: 'Введите число',
    },
    {
      id: 'TJB-I-Q8', assessmentType: 'TJB', variant: 'I', order: 8, type: 'open_explanation',
      topicKk: 'Алгоритмді түсіндіру', topicRu: 'Объяснение алгоритма',
      promptKk: 'Таңдау арқылы сұрыптау (Selection Sort) алгоритмінің жұмыс істеу қағидасын кезең-кезеңімен түсіндіріңіз және [9, 3, 6] мысалын көрсетіңіз.',
      promptRu: 'Пошагово объясните принцип работы сортировки выбором (Selection Sort) на примере массива [9, 3, 6].',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'Қадамдарды ретімен жазыңыз...', placeholderRu: 'Опишите шаги алгоритма...',
    },
    {
      id: 'TJB-I-Q9', assessmentType: 'TJB', variant: 'I', order: 9, type: 'code_write',
      topicKk: 'Python программалау', topicRu: 'Программирование на Python',
      promptKk: 'Фибоначчи тізбегінің n-ші мүшесін (fib(0)=0, fib(1)=1) қайтаратын рекурсивті fib(n) функциясын Python тілінде жазыңыз.',
      promptRu: 'Напишите на Python рекурсивную функцию fib(n), возвращающую n-е число Фибоначчи (fib(0)=0, fib(1)=1).',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'def fib(n):\n    ...', placeholderRu: 'def fib(n):\n    ...',
    },
    {
      id: 'TJB-I-Q10', assessmentType: 'TJB', variant: 'I', order: 10, type: 'code_write',
      topicKk: 'Практикалық есеп / Python', topicRu: 'Практическая задача / Python',
      promptKk: 'Python тілінде бүтін сандар тізімін өсу ретімен сұрыптайтын bubble_sort(arr) функциясын кіріктірілген sort()/sorted() функцияларын ҚОЛДАНБАЙ жазыңыз.',
      promptRu: 'Напишите на Python функцию bubble_sort(arr), сортирующую список чисел по возрастанию БЕЗ использования встроенных sort()/sorted().',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'def bubble_sort(arr):\n    ...', placeholderRu: 'def bubble_sort(arr):\n    ...',
    },

    // ==================== ТЖБ — II НҰСҚА (10 тапсырма = 30 балл) ====================
    {
      id: 'TJB-II-Q1', assessmentType: 'TJB', variant: 'II', order: 1, type: 'single',
      topicKk: 'Рекурсия', topicRu: 'Рекурсия',
      promptKk: 'Функцияның өз ішінен өзін-өзі қайта шақыру тәсілі программалауда қалай аталады?',
      promptRu: 'Как в программировании называется вызов функцией самой себя?',
      optionsKk: ['Рекурсия', 'Инкапсуляция', 'Полиморфизм', 'Агрегация'],
      optionsRu: ['Рекурсия', 'Инкапсуляция', 'Полиморфизм', 'Агрегация'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Рекурсия — есепті өзінің кішігірім көшірмелеріне бөлу арқылы шешу.',
      explanationRu: 'Рекурсия — способ решения задачи через вызов функции самой себя.',
    },
    {
      id: 'TJB-II-Q2', assessmentType: 'TJB', variant: 'II', order: 2, type: 'single',
      topicKk: 'Сұрыптау алгоритмдері', topicRu: 'Алгоритмы сортировки',
      promptKk: '[8, 4, 6, 2] тізімін өсу ретімен көпіршікті сұрыптау (Bubble sort) арқылы БІРІНШІ толық өткеннен кейін тізім қандай күйде болады?',
      promptRu: 'Каким станет список [8, 4, 6, 2] после ПЕРВОГО полного прохода пузырьковой сортировки по возрастанию?',
      optionsKk: ['[4, 6, 2, 8]', '[2, 4, 6, 8]', '[4, 2, 6, 8]', '[8, 6, 4, 2]'],
      optionsRu: ['[4, 6, 2, 8]', '[2, 4, 6, 8]', '[4, 2, 6, 8]', '[8, 6, 4, 2]'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'Бірінші өтуде ең үлкен элемент 8 соңына ауысады: [4, 6, 2, 8].',
      explanationRu: 'После первого прохода наибольший элемент 8 окажется в конце: [4, 6, 2, 8].',
    },
    {
      id: 'TJB-II-Q3', assessmentType: 'TJB', variant: 'II', order: 3, type: 'multiple',
      topicKk: 'Сұрыптау алгоритмдері', topicRu: 'Алгоритмы сортировки',
      promptKk: 'Қай сұрыптау алгоритмдерінің ең нашар жағдайдағы уақыттық күрделілігі O(n²) болады? (Бірнеше жауап)',
      promptRu: 'Какие алгоритмы сортировки имеют сложность O(n²) в худшем случае? (Несколько ответов)',
      optionsKk: ['Көпіршікті сұрыптау (Bubble Sort)', 'Кірістіру арқылы сұрыптау (Insertion Sort)', 'Таңдау арқылы сұрыптау (Selection Sort)', 'Біріктіру арқылы сұрыптау (Merge Sort)'],
      optionsRu: ['Пузырьковая сортировка (Bubble Sort)', 'Сортировка вставками (Insertion Sort)', 'Сортировка выбором (Selection Sort)', 'Сортировка слиянием (Merge Sort)'],
      correctAnswer: [0, 1, 2], points: 3, manualReview: false,
      explanationKk: 'Bubble, Insertion және Selection Sort ең нашар жағдайда O(n²); ал Merge Sort әрқашан O(n log n).',
      explanationRu: 'Bubble, Insertion и Selection Sort — O(n²), а Merge Sort всегда O(n log n).',
    },
    {
      id: 'TJB-II-Q4', assessmentType: 'TJB', variant: 'II', order: 4, type: 'single',
      topicKk: 'Python / Рекурсия', topicRu: 'Python / Рекурсия',
      promptKk: 'Python тіліндегі әдепкі рекурсия тереңдігінің шектеуін (limit) қай модуль арқылы көруге болады?',
      promptRu: 'С помощью какого модуля в Python можно узнать или изменить лимит глубины рекурсии?',
      optionsKk: ['sys (sys.getrecursionlimit())', 'math', 'random', 'datetime'],
      optionsRu: ['sys (sys.getrecursionlimit())', 'math', 'random', 'datetime'],
      correctAnswer: 0, points: 2, manualReview: false,
      explanationKk: 'sys модулінде getrecursionlimit() және setrecursionlimit() функциялары бар.',
      explanationRu: 'В модуле sys находятся функции getrecursionlimit() и setrecursionlimit().',
    },
    {
      id: 'TJB-II-Q5', assessmentType: 'TJB', variant: 'II', order: 5, type: 'single',
      topicKk: 'Python кодын талдау', topicRu: 'Анализ кода Python',
      promptKk: 'Төмендегі функция нені есептейді?',
      promptRu: 'Что вычисляет данная рекурсивная функция?',
      codeSnippet: 'def check(arr):\n    if len(arr) == 0:\n        return 0\n    return arr[0] + check(arr[1:])',
      optionsKk: ['Тізім элементтерінің қосындысын', 'Тізімдегі ең үлкен элементті', 'Тізімнің ұзындығын', 'Тізім элементтерінің көбейтіндісін'],
      optionsRu: ['Сумму элементов списка', 'Максимальный элемент списка', 'Длину списка', 'Произведение элементов списка'],
      correctAnswer: 0, points: 3, manualReview: false,
      explanationKk: 'Әр қадамда бірінші элемент arr[0] қалған бөліктің қосындысына қосылады.',
      explanationRu: 'На каждом шаге первый элемент прибавляется к сумме оставшейся части списка.',
    },
    {
      id: 'TJB-II-Q6', assessmentType: 'TJB', variant: 'II', order: 6, type: 'code_output',
      topicKk: 'Кодтың нәтижесі', topicRu: 'Вывод программы',
      promptKk: 'Төмендегі Python коды орындалғанда экранға не шығады? (тек сан)',
      promptRu: 'Какое число выведет следующий код на Python?',
      codeSnippet: 'def step(n):\n    if n <= 1:\n        return 1\n    return 2 * step(n - 1)\n\nprint(step(5))',
      correctAnswer: ['16'], points: 3, manualReview: false,
      explanationKk: 'step(5) = 2 * 2 * 2 * 2 * 1 = 16.',
      explanationRu: 'step(5) = 2^4 = 16.',
      placeholderKk: 'Жауапты жазыңыз', placeholderRu: 'Введите число',
    },
    {
      id: 'TJB-II-Q7', assessmentType: 'TJB', variant: 'II', order: 7, type: 'short_text',
      topicKk: 'Практикалық есеп', topicRu: 'Практическая задача',
      promptKk: 'Ұзындығы n = 6 элементтен тұратын тізімге көпіршікті сұрыптау (оңтайландырылмаған) жүргізілгенде ең көп дегенде неше жұп салыстыру орындалады? Формула: n * (n - 1) / 2',
      promptRu: 'Сколько сравнений пар выполнит классическая пузырьковая сортировка для списка длиной n = 6? Формула: n * (n - 1) / 2',
      correctAnswer: ['15'], points: 3, manualReview: false,
      explanationKk: '6 * 5 / 2 = 15 салыстыру.',
      explanationRu: '6 * 5 / 2 = 15 сравнений.',
      placeholderKk: 'Санды енгізіңіз', placeholderRu: 'Введите число',
    },
    {
      id: 'TJB-II-Q8', assessmentType: 'TJB', variant: 'II', order: 8, type: 'open_explanation',
      topicKk: 'Алгоритмді түсіндіру', topicRu: 'Объяснение алгоритма',
      promptKk: 'Кірістіру арқылы сұрыптау (Insertion Sort) алгоритмінің жұмыс істеу қағидасын кезең-кезеңімен түсіндіріңіз және [8, 2, 5] мысалын көрсетіңіз.',
      promptRu: 'Пошагово объясните принцип работы сортировки вставками (Insertion Sort) на примере массива [8, 2, 5].',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'Қадамдарды ретімен жазыңыз...', placeholderRu: 'Опишите шаги алгоритма...',
    },
    {
      id: 'TJB-II-Q9', assessmentType: 'TJB', variant: 'II', order: 9, type: 'code_write',
      topicKk: 'Python программалау', topicRu: 'Программирование на Python',
      promptKk: '1-ден n-ге дейінгі барлық натурал сандардың қосындысын рекурсия арқылы табатын sum_to_n(n) функциясын Python тілінде жазыңыз.',
      promptRu: 'Напишите на Python рекурсивную функцию sum_to_n(n), вычисляющую сумму всех натуральных чисел от 1 до n.',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'def sum_to_n(n):\n    ...', placeholderRu: 'def sum_to_n(n):\n    ...',
    },
    {
      id: 'TJB-II-Q10', assessmentType: 'TJB', variant: 'II', order: 10, type: 'code_write',
      topicKk: 'Практикалық есеп / Python', topicRu: 'Практическая задача / Python',
      promptKk: 'Python тілінде бүтін сандар тізімін өсу ретімен сұрыптайтын selection_sort(arr) функциясын кіріктірілген sort()/sorted() функцияларын ҚОЛДАНБАЙ жазыңыз.',
      promptRu: 'Напишите на Python функцию selection_sort(arr), сортирующую список чисел по возрастанию БЕЗ использования встроенных sort()/sorted().',
      correctAnswer: '', points: 4, manualReview: true,
      placeholderKk: 'def selection_sort(arr):\n    ...', placeholderRu: 'def selection_sort(arr):\n    ...',
    },
  ];
}

// ======================= LOW-LEVEL SHEET UTILITIES =======================

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readTable_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0];
  const out = [];
  for (var r = 1; r < values.length; r++) {
    const obj = { _rowIndex: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      obj[String(headers[c])] = values[r][c];
    }
    out.push(obj);
  }
  return out;
}

function appendRowObject_(sheet, obj) {
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const row = headers.map(function (h) {
    const v = obj[String(h)];
    return v === undefined || v === null ? '' : v;
  });
  sheet.appendRow(row);
}

function updateRowByIndex_(sheet, rowIndex, updates) {
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const current = sheet.getRange(rowIndex, 1, 1, lastCol).getValues()[0];
  const next = headers.map(function (h, idx) {
    const key = String(h);
    return Object.prototype.hasOwnProperty.call(updates, key) ? updates[key] : current[idx];
  });
  sheet.getRange(rowIndex, 1, 1, lastCol).setValues([next]);
}

function findAttemptById_(sheet, attemptId) {
  if (!attemptId) return null;
  const rows = readTable_(sheet);
  return rows.find(function (r) { return r.attemptId === attemptId; }) || null;
}

function findActiveOrLatestAttempt_(rows, studentKey) {
  const matches = rows.filter(function (r) { return r.studentKey === studentKey; });
  if (matches.length === 0) return null;
  return matches[matches.length - 1];
}

function getSettingsMap_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  if (!sheet || sheet.getLastRow() <= 1) return {};
  const rows = readTable_(sheet);
  const map = {};
  rows.forEach(function (r) {
    map[String(r.key)] = String(r.value);
  });
  return map;
}

function setSetting_(key, value) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return String(r.key) === String(key); });
  if (existing) {
    updateRowByIndex_(sheet, existing._rowIndex, {
      value: String(value),
      updatedAt: nowIso_(),
    });
  } else {
    appendRowObject_(sheet, {
      key: String(key),
      value: String(value),
      updatedAt: nowIso_(),
    });
  }
}

function appendLog_(attemptId, fullName, className, assessmentType, variant, eventType, details, userAgent) {
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.LOGS);
    appendRowObject_(sheet, {
      logId: 'LOG-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      attemptId: attemptId || '',
      fullName: fullName || '',
      className: className || '',
      assessmentType: assessmentType || '',
      variant: variant || '',
      eventType: eventType || '',
      details: details || '',
      timestamp: nowIso_(),
      userAgent: userAgent || '',
    });
  } catch (_) {}
}

function calcGrade_(pct) {
  const s = getSettingsMap_();
  const g5 = Number(s.grade5Min || 85);
  const g4 = Number(s.grade4Min || 65);
  const g3 = Number(s.grade3Min || 40);
  if (pct >= g5) return '5';
  if (pct >= g4) return '4';
  if (pct >= g3) return '3';
  return '2';
}

function hashSecret_(plain) {
  const props = PropertiesService.getScriptProperties();
  const salt = props.getProperty('SECRET_SALT') || 'default-salt';
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + String(plain),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function normalizeType_(val) {
  const t = String(val || '').toUpperCase().trim();
  if (t === 'BJB' || t === 'БЖБ') return 'BJB';
  if (t === 'TJB' || t === 'ТЖБ') return 'TJB';
  return '';
}

function buildStudentKey_(fullName, className, assessmentType) {
  const norm = function (s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[«»"'`()]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  };
  return norm(fullName) + '|' + norm(className) + '|' + assessmentType;
}

function safeJsonParse_(str, fallback) {
  if (str === undefined || str === null || str === '') return fallback;
  if (typeof str === 'object') return str;
  try {
    return JSON.parse(String(str));
  } catch (_) {
    return fallback;
  }
}

function mergeObjects_(a, b) {
  const out = {};
  Object.keys(a || {}).forEach(function (k) { out[k] = a[k]; });
  Object.keys(b || {}).forEach(function (k) { out[k] = b[k]; });
  return out;
}

function cloneWithoutMeta_(row) {
  const copy = {};
  Object.keys(row).forEach(function (k) {
    if (k !== '_rowIndex') copy[k] = row[k];
  });
  return copy;
}

function nowIso_() {
  return new Date().toISOString();
}

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
