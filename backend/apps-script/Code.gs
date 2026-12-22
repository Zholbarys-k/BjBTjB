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
  SUBJECTS: 'Subjects',
  CLASSES: 'Classes',
  TEACHERS: 'Teachers',
};

const MAX_CODE_FAILS = 3;
const CODE_LOCKOUT_MS = 5 * 60 * 1000; // 5 минут
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000; // 8 сағат
const UNLOCK_TOKEN_MS = 30 * 60 * 1000; // 30 минут

const DEFAULT_SETTINGS = {
  bjbOpen: 'true',
  tjbOpen: 'true',
  bjbDurationMin: '40',
  tjbDurationMin: '40',
  bjbAccessEnabled: 'true',
  tjbAccessEnabled: 'true',
  showScoreToStudent: 'true',
  showAnswersToStudent: 'false',
  grade5Min: '87', // 26–30 / 30 (Жоғары)
  grade4Min: '67', // 20–25 / 30 (Жақсы)
  grade3Min: '40', // 12–19 / 30 (Қанағаттанарлық)
  platformTitle: 'БЖБ / ТЖБ ONLINE',
  subjectKk: 'Информатика',
  subjectRu: 'Информатика',
  tjbVariantCounter: '0',
  heartbeatTimeoutSec: '90',
  maxWarnings: '3',
};

/**
 * Қауіпсіз бастапқы орнату — Google Apps Script редакторынан бір рет іске қосыңыз.
 * Құпия кодтар Script Properties ішінде salted SHA-256 хэш түрінде сақталады.
 */
function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet_(ss, SHEETS.ATTEMPTS, [
    'attemptId', 'sessionToken', 'studentKey', 'fullName', 'className', 'subjectId', 'subject',
    'gradeLevel', 'assessmentType', 'variant', 'status', 'answersJson', 'questionTimesJson',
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
    'id', 'subjectId', 'grade', 'assessmentType', 'variant', 'order', 'type', 'topicKk', 'topicRu',
    'promptKk', 'promptRu', 'codeSnippet', 'optionsJsonKk', 'optionsJsonRu',
    'correctAnswerJson', 'points', 'manualReview', 'explanationKk',
    'explanationRu', 'placeholderKk', 'placeholderRu',
  ]);

  ensureSheet_(ss, SHEETS.SETTINGS, ['key', 'value', 'updatedAt']);

  ensureSheet_(ss, SHEETS.ACCESS, [
    'deviceKey', 'assessmentType', 'failCount', 'lockedUntil', 'updatedAt',
  ]);

  ensureSheet_(ss, SHEETS.ADMIN_SESSIONS, [
    'token', 'role', 'teacherId', 'username', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'createdAt', 'expiresAt',
  ]);

  ensureSheet_(ss, SHEETS.SUBJECTS, ['id', 'nameKk', 'nameRu', 'active', 'order']);

  ensureSheet_(ss, SHEETS.CLASSES, ['id', 'name', 'grade', 'active', 'order']);

  ensureSheet_(ss, SHEETS.TEACHERS, [
    'teacherId', 'username', 'passwordHash', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'active', 'createdAt', 'updatedAt',
  ]);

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

  // БЖБ кіру коды (әдепкі: Script Properties ішіндегі BJB_INIT_CODE немесе 7056850100)
  if (!props.getProperty('BJB_ACCESS_HASH')) {
    const bjbCode = props.getProperty('BJB_INIT_CODE') || '7056850100';
    props.setProperty('BJB_ACCESS_HASH', hashSecret_(bjbCode));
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

  // Seed default question bank or append newly added subjects (e.g. Physics 11)
  seedMissingDefaultQuestions_();

  // Seed default subject & classes if empty
  seedDefaultSubjectsAndClasses_();
  invalidateConfigCache_();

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

/**
 * 10-сынып (10class.docx) жаңа тапсырмалар базасын Google Sheets ішіне қайта толтыру.
 */
function resetQuestionsToDefault() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  if (sheet.getLastRow() > 1) {
    sheet.deleteRows(2, sheet.getLastRow() - 1);
  }
  seedDefaultQuestions_();
  setSetting_('bjbDurationMin', '40');
  setSetting_('tjbDurationMin', '40');
  setSetting_('grade5Min', '87');
  setSetting_('grade4Min', '67');
  setSetting_('grade3Min', '40');
  Logger.log('10-сынып тапсырмалар базасы (БЖБ + ТЖБ I/II нұсқа, 30 балл) сәтті жаңартылды!');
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

    // Lock only actions that insert rows, rotate shared variant counter, or mutate admin tables
    const writeActions = [
      'verifyAccessCode', 'startAttempt',
      'logViolation', 'submitAttempt', 'adminLogin', 'teacherLogin', 'adminLogout',
      'adminGradeAttempt', 'adminUnlockAttempt', 'adminDeleteAttempt',
      'adminUpdateSettings', 'adminSaveQuestion', 'adminDeleteQuestion',
      'adminResetQuestions', 'adminSaveSubject', 'adminDeleteSubject',
      'adminSaveClass', 'adminDeleteClass', 'adminSaveTeacher', 'adminDeleteTeacher',
      'adminClearLogs',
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

      case 'studentGetPortal':
        return jsonResponse_(handleStudentGetPortal_(body));

      case 'adminLogin':
        return jsonResponse_(handleAdminLogin_(body));

      case 'teacherLogin':
        return jsonResponse_(handleTeacherLogin_(body));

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

      case 'adminSaveSubject':
        return jsonResponse_(handleAdminSaveSubject_(body));

      case 'adminDeleteSubject':
        return jsonResponse_(handleAdminDeleteSubject_(body));

      case 'adminSaveClass':
        return jsonResponse_(handleAdminSaveClass_(body));

      case 'adminDeleteClass':
        return jsonResponse_(handleAdminDeleteClass_(body));

      case 'adminSaveTeacher':
        return jsonResponse_(handleAdminSaveTeacher_(body));

      case 'adminDeleteTeacher':
        return jsonResponse_(handleAdminDeleteTeacher_(body));

      case 'adminClearLogs':
        return jsonResponse_(handleAdminClearLogs_(body));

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
  const cache = CacheService.getScriptCache();
  const cached = cache.get('public_config_v2');
  if (cached) {
    try { return JSON.parse(cached); } catch (_) {}
  }

  const s = getSettingsMap_();
  const props = PropertiesService.getScriptProperties();
  const subjects = getSubjects_().filter(function (sub) { return sub.active; });
  const classes = getClasses_().filter(function (cls) { return cls.active; });
  const allQ = getAllQuestions_();

  const questionStats = {};
  allQ.forEach(function (q) {
    if (q.variant !== 'I') return;
    const key = (q.subjectId || 'informatics') + '|' + (q.grade || '10') + '|' + q.assessmentType;
    if (!questionStats[key]) questionStats[key] = { count: 0, maxScore: 0 };
    questionStats[key].count += 1;
    questionStats[key].maxScore += Number(q.points || 0);
  });

  const bjbInf10 = questionStats['informatics|10|BJB'] || { count: 18, maxScore: 30 };
  const tjbInf10 = questionStats['informatics|10|TJB'] || { count: 18, maxScore: 30 };

  const cfg = {
    bjbOpen: s.bjbOpen !== 'false',
    tjbOpen: s.tjbOpen !== 'false',
    bjbDurationMin: Number(s.bjbDurationMin || 40),
    tjbDurationMin: Number(s.tjbDurationMin || 40),
    bjbAccessEnabled: s.bjbAccessEnabled === 'true' && Boolean(props.getProperty('BJB_ACCESS_HASH')),
    tjbAccessEnabled: s.tjbAccessEnabled !== 'false' && Boolean(props.getProperty('TJB_ACCESS_HASH')),
    showScoreToStudent: s.showScoreToStudent !== 'false',
    showAnswersToStudent: s.showAnswersToStudent === 'true',
    grade5Min: Number(s.grade5Min || 87),
    grade4Min: Number(s.grade4Min || 67),
    grade3Min: Number(s.grade3Min || 40),
    maxWarnings: Math.max(1, Number(s.maxWarnings || 3)),
    platformTitle: s.platformTitle || 'БЖБ / ТЖБ ONLINE',
    subjectKk: s.subjectKk || 'Информатика',
    subjectRu: s.subjectRu || 'Информатика',
    bjbQuestionCount: bjbInf10.count,
    tjbQuestionCount: tjbInf10.count,
    bjbMaxScore: bjbInf10.maxScore,
    tjbMaxScore: tjbInf10.maxScore,
    adminConfigured: Boolean(props.getProperty('ADMIN_CODE_HASH')),
    subjects: subjects,
    classes: classes,
    questionStats: questionStats,
  };

  try { cache.put('public_config_v2', JSON.stringify(cfg), 300); } catch (_) {}
  return cfg;
}

function invalidateConfigCache_() {
  try {
    CacheService.getScriptCache().removeAll(['public_config_v2', 'all_questions_v2']);
  } catch (_) {}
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
  const subjectId = String(body.subjectId || 'informatics').trim();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const rows = readTable_(sheet);

  let match = null;
  if (attemptId) {
    match = rows.find(function (r) { return r.attemptId === attemptId; });
  }
  if (!match && assessmentType && fullName && className) {
    const key = buildStudentKey_(fullName, className, assessmentType, subjectId);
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
  const subjectId = String(body.subjectId || 'informatics').trim();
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

  const subjectsList = getSubjects_();
  const subjectObj = subjectsList.find(function (sub) { return sub.id === subjectId; });
  const subjectName = subjectObj ? subjectObj.nameKk : (s.subjectKk || 'Информатика');
  const classesList = getClasses_();
  const classObj = classesList.find(function (c) { return c.name === className; });
  const gradeMatch = className.match(/\d+/);
  const gradeLevel = classObj ? String(classObj.grade) : (gradeMatch ? gradeMatch[0] : '10');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const attemptsSheet = ss.getSheetByName(SHEETS.ATTEMPTS);
  const rows = readTable_(attemptsSheet);
  const studentKey = buildStudentKey_(fullName, className, assessmentType, subjectId);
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

  const questions = getQuestionsFor_(assessmentType, variant, subjectId, gradeLevel);
  if (questions.length === 0) {
    return {
      ok: false,
      error: 'NO_QUESTIONS_FOR_SUBJECT_GRADE',
      message: 'Таңдалған пән мен сынып үшін тапсырмалар әлі қосылмаған.',
    };
  }
  const durationMin = Number(assessmentType === 'TJB' ? (s.tjbDurationMin || 40) : (s.bjbDurationMin || 40));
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
    subjectId: subjectId,
    subject: subjectName,
    gradeLevel: gradeLevel,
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

  appendLog_(attemptId, fullName, className, assessmentType, variant, 'attempt_started', 'Subject: ' + subjectName + ' (' + gradeLevel + '); Duration: ' + durationMin + ' min; device: ' + deviceId, userAgent);

  return {
    ok: true,
    attempt: {
      attemptId: attemptId,
      sessionToken: sessionToken,
      fullName: fullName,
      className: className,
      subjectId: subjectId,
      subject: subjectName,
      gradeLevel: gradeLevel,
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

  const s = getSettingsMap_();
  const maxWarnings = Math.max(1, Number(s.maxWarnings || 3));
  const shouldFinish = forceFinish || newViolationCount >= maxWarnings || eventType === 'page_reload' || eventType === 'browser_reopen';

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
  const questions = getQuestionsFor_(row.assessmentType, row.variant, row.subjectId || 'informatics', row.gradeLevel || '10');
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
      return String(v || '')
        .trim()
        .toLowerCase()
        .replace(/[\[\]()'"`]/g, '')
        .replace(/[,;]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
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
    const questions = getQuestionsFor_(row.assessmentType, row.variant, row.subjectId || 'informatics', row.gradeLevel || '10');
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

// ======================= STUDENT PORTAL =======================

function handleStudentGetPortal_(body) {
  const fullName = String(body.fullName || '').trim().replace(/\s+/g, ' ');
  const className = String(body.className || '').trim().replace(/\s+/g, ' ');
  if (fullName.split(' ').filter(Boolean).length < 2 || !className) {
    return {
      ok: false,
      error: 'INVALID_STUDENT',
      message: 'Аты-жөні (кемінде 2 сөз) мен сыныбын енгізіңіз.',
    };
  }

  const norm = function (v) {
    return String(v || '').toLowerCase().replace(/[«»"'`()]/g, '').replace(/\s+/g, ' ').trim();
  };
  const targetName = norm(fullName);
  const targetClass = norm(className);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rows = readTable_(ss.getSheetByName(SHEETS.ATTEMPTS));
  const settings = getSettingsMap_();
  const showAnswers = settings.showAnswersToStudent === 'true';

  const myRows = rows.filter(function (r) {
    return norm(r.fullName) === targetName && norm(r.className) === targetClass;
  });

  const myAttempts = myRows.map(function (r) {
    const subjectId = String(r.subjectId || 'informatics');
    const gradeLevel = String(r.gradeLevel || '10');
    const questions = getQuestionsFor_(r.assessmentType, r.variant, subjectId, gradeLevel);
    const answers = safeJsonParse_(r.answersJson, {});
    const autoScores = safeJsonParse_(r.autoScoresJson, {});
    const manualScores = safeJsonParse_(r.manualScoresJson, {});

    const tasks = questions.map(function (q) {
      const item = {
        id: q.id,
        promptKk: q.promptKk,
        promptRu: q.promptRu,
        points: q.points,
        manualReview: q.manualReview,
        studentAnswer: answers[q.id],
        earned: q.manualReview ? manualScores[q.id] : autoScores[q.id],
      };
      if (showAnswers) {
        item.correctAnswer = q.correctAnswer;
        item.explanationKk = q.explanationKk;
        item.explanationRu = q.explanationRu;
      }
      return item;
    });

    return {
      attemptId: r.attemptId,
      fullName: r.fullName,
      className: r.className,
      subjectId: subjectId,
      subject: r.subject || 'Информатика',
      assessmentType: r.assessmentType,
      variant: r.variant,
      status: r.status,
      autoScore: Number(r.autoScore || 0),
      manualScore: Number(r.manualScore || 0),
      totalScore: Number(r.totalScore || 0),
      maxScore: Number(r.maxScore || 0),
      percentage: Number(r.percentage || 0),
      grade: String(r.grade || ''),
      durationSec: Number(r.durationSec || 0),
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      teacherComment: r.teacherComment || '',
      tasks: tasks,
    };
  }).reverse();

  // Compute student's own stats & quality of knowledge (Білім сапасы = share of 4 & 5 grades / avg %)
  const graded = myAttempts.filter(function (a) { return a.status !== 'in_progress'; });
  const avgPct = graded.length > 0
    ? Math.round(graded.reduce(function (s, a) { return s + a.percentage; }, 0) / graded.length * 10) / 10
    : 0;
  const highQualityCount = graded.filter(function (a) { return a.grade === '4' || a.grade === '5'; }).length;
  const qualityPct = graded.length > 0 ? Math.round((highQualityCount / graded.length) * 100) : 0;

  // Subject leaderboard (NEVER exposes other students' individual answers)
  const rankings = rows
    .filter(function (r) { return r.status !== 'in_progress'; })
    .map(function (r) {
      return {
        fullName: r.fullName,
        className: r.className,
        subjectId: String(r.subjectId || 'informatics'),
        subject: r.subject || 'Информатика',
        assessmentType: r.assessmentType,
        totalScore: Number(r.totalScore || 0),
        maxScore: Number(r.maxScore || 0),
        percentage: Number(r.percentage || 0),
        grade: String(r.grade || ''),
        isMe: norm(r.fullName) === targetName && norm(r.className) === targetClass,
      };
    })
    .sort(function (a, b) { return b.percentage - a.percentage || b.totalScore - a.totalScore; });

  return {
    ok: true,
    student: { fullName: fullName, className: className },
    myStats: {
      totalWorks: graded.length,
      avgPercentage: avgPct,
      qualityPercentage: qualityPct,
      highQualityCount: highQualityCount,
    },
    myAttempts: myAttempts,
    rankings: rankings,
    subjects: getSubjects_().filter(function (sub) { return sub.active; }),
    showAnswers: showAnswers,
    serverTime: nowIso_(),
  };
}

// ======================= TEACHER & ADMIN PANEL (RBAC) =======================

function handleAdminLogin_(body) {
  const code = String(body.code || '').trim();
  const props = PropertiesService.getScriptProperties();
  const storedHash = props.getProperty('ADMIN_CODE_HASH');

  if (!storedHash) {
    return {
      ok: false,
      error: 'ADMIN_NOT_CONFIGURED',
      message: 'Админ коды әлі орнатылмаған. Google Apps Script ішінде setAdminCode("...") функциясын іске қосыңыз.',
    };
  }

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
      message: 'Админнің құпия коды қате.',
      remainingAttempts: Math.max(0, 5 - (fails + 1)),
    };
  }

  cache.remove(failKey);
  const token = 'ADM-' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const nowMs = Date.now();
  const expMs = nowMs + ADMIN_SESSION_MS;
  const sessionSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ADMIN_SESSIONS);
  ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), SHEETS.ADMIN_SESSIONS, [
    'token', 'role', 'teacherId', 'username', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'createdAt', 'expiresAt',
  ]);
  appendRowObject_(sessionSheet, {
    token: token,
    role: 'admin',
    teacherId: 'ADMIN',
    username: 'admin',
    fullName: 'Администратор',
    assignedSubjectsJson: '["*"]',
    assignedClassesJson: '["*"]',
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expMs).toISOString(),
  });

  return {
    ok: true,
    adminToken: token,
    role: 'admin',
    fullName: 'Администратор',
    expiresAt: new Date(expMs).toISOString(),
    serverTime: new Date(nowMs).toISOString(),
  };
}

function handleTeacherLogin_(body) {
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!username || !password) {
    return { ok: false, error: 'INVALID_CREDENTIALS', message: 'Логин мен парольді енгізіңіз.' };
  }

  const cache = CacheService.getScriptCache();
  const failKey = 'teacher_fail_' + String(body.deviceId || 'global').slice(0, 40);
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) {
    return { ok: false, error: 'ADMIN_LOCKED', message: 'Тым көп қате әрекет. 10 минуттан кейін қайталап көріңіз.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, SHEETS.TEACHERS, [
    'teacherId', 'username', 'passwordHash', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'active', 'createdAt', 'updatedAt',
  ]);
  const teachers = readTable_(ss.getSheetByName(SHEETS.TEACHERS));
  const match = teachers.find(function (t) {
    return String(t.username || '').trim().toLowerCase() === username;
  });

  if (!match || String(match.active) === 'false' || hashSecret_(password) !== String(match.passwordHash)) {
    cache.put(failKey, String(fails + 1), 600);
    return {
      ok: false,
      error: 'INVALID_CREDENTIALS',
      message: 'Логин немесе пароль қате (немесе аккаунт өшірілген).',
      remainingAttempts: Math.max(0, 5 - (fails + 1)),
    };
  }

  cache.remove(failKey);
  const token = 'TCH-' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const nowMs = Date.now();
  const expMs = nowMs + ADMIN_SESSION_MS;
  const sessionSheet = ss.getSheetByName(SHEETS.ADMIN_SESSIONS);
  ensureSheet_(ss, SHEETS.ADMIN_SESSIONS, [
    'token', 'role', 'teacherId', 'username', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'createdAt', 'expiresAt',
  ]);
  appendRowObject_(sessionSheet, {
    token: token,
    role: 'teacher',
    teacherId: match.teacherId,
    username: match.username,
    fullName: match.fullName,
    assignedSubjectsJson: match.assignedSubjectsJson || '["*"]',
    assignedClassesJson: match.assignedClassesJson || '["*"]',
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expMs).toISOString(),
  });

  return {
    ok: true,
    adminToken: token,
    role: 'teacher',
    fullName: match.fullName,
    username: match.username,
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

function requireSession_(token, requireSuperAdmin) {
  if (!token) throw new Error('UNAUTHORIZED');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ADMIN_SESSIONS);
  const rows = readTable_(sheet);
  const match = rows.find(function (r) { return r.token === String(token); });
  if (!match) throw new Error('UNAUTHORIZED');
  if (new Date(match.expiresAt).getTime() <= Date.now()) {
    sheet.deleteRow(match._rowIndex);
    throw new Error('SESSION_EXPIRED');
  }
  const role = String(match.role || 'admin');
  if (requireSuperAdmin && role !== 'admin') {
    throw new Error('FORBIDDEN');
  }
  return {
    token: match.token,
    role: role,
    teacherId: match.teacherId || 'ADMIN',
    username: match.username || 'admin',
    fullName: match.fullName || 'Администратор',
    assignedSubjects: safeJsonParse_(match.assignedSubjectsJson, ['*']),
    assignedClasses: safeJsonParse_(match.assignedClassesJson, ['*']),
  };
}

function isAttemptAllowedForSession_(attempt, session) {
  if (session.role === 'admin') return true;
  const subOk = session.assignedSubjects.indexOf('*') !== -1 ||
    session.assignedSubjects.indexOf(attempt.subjectId || 'informatics') !== -1;
  const clsOk = session.assignedClasses.indexOf('*') !== -1 ||
    session.assignedClasses.indexOf(attempt.className) !== -1;
  return subOk && clsOk;
}

function handleAdminGetDashboard_(body) {
  const session = requireSession_(body.adminToken, false);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const allAttempts = readTable_(ss.getSheetByName(SHEETS.ATTEMPTS)).map(function (r) {
    const obj = cloneWithoutMeta_(r);
    delete obj.sessionToken;
    obj.subjectId = r.subjectId || 'informatics';
    obj.subject = r.subject || 'Информатика';
    obj.gradeLevel = r.gradeLevel || '10';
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

  const attempts = allAttempts.filter(function (a) { return isAttemptAllowedForSession_(a, session); });
  const allowedAttemptIds = {};
  attempts.forEach(function (a) { allowedAttemptIds[a.attemptId] = true; });

  const allLogs = readTable_(ss.getSheetByName(SHEETS.LOGS)).map(cloneWithoutMeta_).reverse();
  const logs = (session.role === 'admin'
    ? allLogs
    : allLogs.filter(function (l) { return allowedAttemptIds[l.attemptId] || session.assignedClasses.indexOf(l.className) !== -1; })
  ).slice(0, 500);

  const allQuestions = getAllQuestions_();
  const questions = session.role === 'admin' || session.assignedSubjects.indexOf('*') !== -1
    ? allQuestions
    : allQuestions.filter(function (q) { return session.assignedSubjects.indexOf(q.subjectId || 'informatics') !== -1; });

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
    sessionInfo: {
      role: session.role,
      username: session.username,
      fullName: session.fullName,
      assignedSubjects: session.assignedSubjects,
      assignedClasses: session.assignedClasses,
    },
    attempts: attempts,
    logs: logs,
    questions: questions,
    subjects: getSubjects_(),
    classes: getClasses_(),
    teachers: session.role === 'admin' ? getTeachersSanitized_() : [],
    settings: config,
    stats: stats,
    serverTime: nowIso_(),
  };
}

function handleAdminGetAttemptDetail_(body) {
  const session = requireSession_(body.adminToken, false);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, String(body.attemptId || ''));
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  if (!isAttemptAllowedForSession_(row, session)) throw new Error('FORBIDDEN');

  const attempt = cloneWithoutMeta_(row);
  delete attempt.sessionToken;
  attempt.subjectId = row.subjectId || 'informatics';
  attempt.gradeLevel = row.gradeLevel || '10';
  attempt.answers = safeJsonParse_(row.answersJson, {});
  attempt.questionTimes = safeJsonParse_(row.questionTimesJson, {});
  attempt.autoScores = safeJsonParse_(row.autoScoresJson, {});
  attempt.manualScores = safeJsonParse_(row.manualScoresJson, {});

  const questions = getQuestionsFor_(row.assessmentType, row.variant, attempt.subjectId, attempt.gradeLevel);
  const logs = readTable_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.LOGS))
    .filter(function (l) { return l.attemptId === row.attemptId; })
    .map(cloneWithoutMeta_);

  return { ok: true, attempt: attempt, questions: questions, logs: logs };
}

function handleAdminGradeAttempt_(body) {
  const session = requireSession_(body.adminToken, false);
  const attemptId = String(body.attemptId || '');
  const manualScores = body.manualScores && typeof body.manualScores === 'object' ? body.manualScores : {};
  const teacherComment = String(body.teacherComment || '').slice(0, 1000);

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  if (!isAttemptAllowedForSession_(row, session)) throw new Error('FORBIDDEN');

  const questions = getQuestionsFor_(row.assessmentType, row.variant, row.subjectId || 'informatics', row.gradeLevel || '10');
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
  const session = requireSession_(body.adminToken, false);
  const attemptId = String(body.attemptId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  if (!isAttemptAllowedForSession_(row, session)) throw new Error('FORBIDDEN');

  // Mark studentKey as archived so the student can legitimately start a fresh attempt
  const archivedKey = row.studentKey + '|unlocked_' + Date.now();
  updateRowByIndex_(sheet, row._rowIndex, {
    studentKey: archivedKey,
    unlockedAt: nowIso_(),
  });
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'teacher_unlocked', 'Unlocked by ' + session.username, '');

  return { ok: true, serverTime: nowIso_() };
}

function handleAdminDeleteAttempt_(body) {
  const session = requireSession_(body.adminToken, false);
  const attemptId = String(body.attemptId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ATTEMPTS);
  const row = findAttemptById_(sheet, attemptId);
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  if (!isAttemptAllowedForSession_(row, session)) throw new Error('FORBIDDEN');
  sheet.deleteRow(row._rowIndex);
  appendLog_(attemptId, row.fullName, row.className, row.assessmentType, row.variant, 'teacher_deleted', 'Removed by ' + session.username, '');
  return { ok: true, serverTime: nowIso_() };
}

function handleAdminUpdateSettings_(body) {
  const session = requireSession_(body.adminToken, false);
  const s = body.settings || {};

  // Teachers can update BJB/TJB open status, durations, and BJB/TJB access codes.
  // Only Super Admin can update global grading thresholds, visibility, or admin password.
  const teacherAllowedKeys = ['bjbOpen', 'tjbOpen', 'bjbDurationMin', 'tjbDurationMin'];
  const adminOnlyKeys = [
    'bjbAccessEnabled', 'tjbAccessEnabled', 'showScoreToStudent',
    'showAnswersToStudent', 'grade5Min', 'grade4Min', 'grade3Min', 'platformTitle', 'maxWarnings',
  ];

  teacherAllowedKeys.forEach(function (k) {
    if (s[k] !== undefined && s[k] !== null) {
      setSetting_(k, String(s[k]));
    }
  });

  if (session.role === 'admin') {
    adminOnlyKeys.forEach(function (k) {
      if (s[k] !== undefined && s[k] !== null) {
        setSetting_(k, String(s[k]));
      }
    });
  }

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
  if (session.role === 'admin' && s.newAdminCode && String(s.newAdminCode).trim().length >= 4) {
    props.setProperty('ADMIN_CODE_HASH', hashSecret_(String(s.newAdminCode).trim()));
  }

  invalidateConfigCache_();
  return { ok: true, settings: getPublicConfig_(), serverTime: nowIso_() };
}

function handleAdminSaveQuestion_(body) {
  const session = requireSession_(body.adminToken, false);
  const q = body.question;
  if (!q || !q.id) return { ok: false, error: 'INVALID_QUESTION' };
  const subjectId = String(q.subjectId || 'informatics');
  if (session.role !== 'admin' && session.assignedSubjects.indexOf('*') === -1 && session.assignedSubjects.indexOf(subjectId) === -1) {
    throw new Error('FORBIDDEN');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEETS.QUESTIONS);
  ensureSheet_(ss, SHEETS.QUESTIONS, [
    'id', 'subjectId', 'grade', 'assessmentType', 'variant', 'order', 'type', 'topicKk', 'topicRu',
    'promptKk', 'promptRu', 'codeSnippet', 'optionsJsonKk', 'optionsJsonRu',
    'correctAnswerJson', 'points', 'manualReview', 'explanationKk',
    'explanationRu', 'placeholderKk', 'placeholderRu',
  ]);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === q.id; });

  const record = {
    id: String(q.id),
    subjectId: subjectId,
    grade: String(q.grade || '10'),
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

  invalidateConfigCache_();
  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

function handleAdminDeleteQuestion_(body) {
  requireSession_(body.adminToken, false);
  const id = String(body.questionId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === id; });
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(existing._rowIndex);
  invalidateConfigCache_();
  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

function handleAdminResetQuestions_(body) {
  requireSession_(body.adminToken, true);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  if (sheet.getLastRow() > 1) {
    sheet.deleteRows(2, sheet.getLastRow() - 1);
  }
  seedDefaultQuestions_();
  invalidateConfigCache_();
  return { ok: true, questions: getAllQuestions_(), serverTime: nowIso_() };
}

// ======================= SUBJECTS, CLASSES & TEACHERS (ADMIN ONLY) =======================

function getSubjects_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.SUBJECTS, ['id', 'nameKk', 'nameRu', 'active', 'order']);
  const rows = readTable_(sheet);
  if (rows.length === 0) {
    seedDefaultSubjectsAndClasses_();
    return readTable_(sheet).map(parseSubjectRow_);
  }
  return rows.map(parseSubjectRow_).sort(function (a, b) { return a.order - b.order; });
}

function parseSubjectRow_(r) {
  return {
    id: String(r.id),
    nameKk: String(r.nameKk || r.id),
    nameRu: String(r.nameRu || r.nameKk || r.id),
    active: String(r.active) !== 'false',
    order: Number(r.order || 0),
  };
}

function getClasses_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.CLASSES, ['id', 'name', 'grade', 'active', 'order']);
  const rows = readTable_(sheet);
  if (rows.length === 0) {
    seedDefaultSubjectsAndClasses_();
    return readTable_(sheet).map(parseClassRow_);
  }
  return rows.map(parseClassRow_).sort(function (a, b) {
    if (a.grade !== b.grade) return Number(a.grade) - Number(b.grade);
    return a.order - b.order || a.name.localeCompare(b.name);
  });
}

function parseClassRow_(r) {
  return {
    id: String(r.id),
    name: String(r.name),
    grade: String(r.grade || '10'),
    active: String(r.active) !== 'false',
    order: Number(r.order || 0),
  };
}

function getTeachersSanitized_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.TEACHERS, [
    'teacherId', 'username', 'passwordHash', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'active', 'createdAt', 'updatedAt',
  ]);
  return readTable_(sheet).map(function (r) {
    return {
      teacherId: String(r.teacherId),
      username: String(r.username),
      fullName: String(r.fullName),
      assignedSubjects: safeJsonParse_(r.assignedSubjectsJson, ['*']),
      assignedClasses: safeJsonParse_(r.assignedClassesJson, ['*']),
      active: String(r.active) !== 'false',
      createdAt: String(r.createdAt || ''),
      updatedAt: String(r.updatedAt || ''),
    };
  });
}

function seedDefaultSubjectsAndClasses_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const subSheet = ensureSheet_(ss, SHEETS.SUBJECTS, ['id', 'nameKk', 'nameRu', 'active', 'order']);
  const existingSubs = readTable_(subSheet).map(function (r) { return String(r.id); });
  if (existingSubs.indexOf('informatics') === -1) {
    appendRowObject_(subSheet, {
      id: 'informatics',
      nameKk: 'Информатика',
      nameRu: 'Информатика',
      active: 'true',
      order: 1,
    });
  }
  if (existingSubs.indexOf('physics') === -1) {
    appendRowObject_(subSheet, {
      id: 'physics',
      nameKk: 'Физика',
      nameRu: 'Физика',
      active: 'true',
      order: 2,
    });
  }

  const clsSheet = ensureSheet_(ss, SHEETS.CLASSES, ['id', 'name', 'grade', 'active', 'order']);
  if (clsSheet.getLastRow() <= 1) {
    const defaults = [
      { id: 'CLS-7A', name: '7 «А»', grade: '7', order: 1 },
      { id: 'CLS-8A', name: '8 «А»', grade: '8', order: 2 },
      { id: 'CLS-9A', name: '9 «А»', grade: '9', order: 3 },
      { id: 'CLS-10A', name: '10 «А»', grade: '10', order: 4 },
      { id: 'CLS-10B', name: '10 «Б»', grade: '10', order: 5 },
      { id: 'CLS-11A', name: '11 «А»', grade: '11', order: 6 },
      { id: 'CLS-11B', name: '11 «Б»', grade: '11', order: 7 },
    ];
    defaults.forEach(function (c) {
      appendRowObject_(clsSheet, {
        id: c.id,
        name: c.name,
        grade: c.grade,
        active: 'true',
        order: c.order,
      });
    });
  }
}

function handleAdminSaveSubject_(body) {
  requireSession_(body.adminToken, true);
  const sub = body.subject;
  if (!sub || !sub.nameKk) return { ok: false, error: 'INVALID_SUBJECT' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.SUBJECTS, ['id', 'nameKk', 'nameRu', 'active', 'order']);
  const rows = readTable_(sheet);
  const id = String(sub.id || ('subj-' + Utilities.getUuid().slice(0, 6))).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const existing = rows.find(function (r) { return r.id === id; });

  const record = {
    id: id,
    nameKk: String(sub.nameKk).trim(),
    nameRu: String(sub.nameRu || sub.nameKk).trim(),
    active: sub.active !== false ? 'true' : 'false',
    order: Number(sub.order || rows.length + 1),
  };

  if (existing) updateRowByIndex_(sheet, existing._rowIndex, record);
  else appendRowObject_(sheet, record);

  invalidateConfigCache_();
  return { ok: true, subjects: getSubjects_(), serverTime: nowIso_() };
}

function handleAdminDeleteSubject_(body) {
  requireSession_(body.adminToken, true);
  const id = String(body.subjectId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SUBJECTS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === id; });
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(existing._rowIndex);
  invalidateConfigCache_();
  return { ok: true, subjects: getSubjects_(), serverTime: nowIso_() };
}

function handleAdminSaveClass_(body) {
  requireSession_(body.adminToken, true);
  const cls = body.classItem;
  if (!cls || !cls.name) return { ok: false, error: 'INVALID_CLASS' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.CLASSES, ['id', 'name', 'grade', 'active', 'order']);
  const rows = readTable_(sheet);
  const id = String(cls.id || ('CLS-' + Utilities.getUuid().slice(0, 6).toUpperCase()));
  const existing = rows.find(function (r) { return r.id === id; });

  const record = {
    id: id,
    name: String(cls.name).trim(),
    grade: String(cls.grade || '10').trim(),
    active: cls.active !== false ? 'true' : 'false',
    order: Number(cls.order || rows.length + 1),
  };

  if (existing) updateRowByIndex_(sheet, existing._rowIndex, record);
  else appendRowObject_(sheet, record);

  invalidateConfigCache_();
  return { ok: true, classes: getClasses_(), serverTime: nowIso_() };
}

function handleAdminDeleteClass_(body) {
  requireSession_(body.adminToken, true);
  const id = String(body.classId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.CLASSES);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.id === id; });
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(existing._rowIndex);
  invalidateConfigCache_();
  return { ok: true, classes: getClasses_(), serverTime: nowIso_() };
}

function handleAdminSaveTeacher_(body) {
  requireSession_(body.adminToken, true);
  const t = body.teacher;
  if (!t || !t.username || !t.fullName) {
    return { ok: false, error: 'INVALID_TEACHER', message: 'Мұғалімнің аты-жөні мен логині міндетті.' };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureSheet_(ss, SHEETS.TEACHERS, [
    'teacherId', 'username', 'passwordHash', 'fullName',
    'assignedSubjectsJson', 'assignedClassesJson', 'active', 'createdAt', 'updatedAt',
  ]);
  const rows = readTable_(sheet);
  const cleanUsername = String(t.username).trim().toLowerCase();
  const existingById = t.teacherId ? rows.find(function (r) { return r.teacherId === t.teacherId; }) : null;
  const duplicateUser = rows.find(function (r) {
    return String(r.username || '').trim().toLowerCase() === cleanUsername &&
      (!existingById || r.teacherId !== existingById.teacherId);
  });
  if (duplicateUser) {
    return { ok: false, error: 'USERNAME_EXISTS', message: 'Бұл логин басқа мұғалімде тіркелген.' };
  }

  const newPass = String(t.password || '').trim();
  if (!existingById && newPass.length < 4) {
    return { ok: false, error: 'WEAK_PASSWORD', message: 'Пароль кемінде 4 таңбадан тұруы керек.' };
  }

  const passwordHash = newPass.length >= 4
    ? hashSecret_(newPass)
    : (existingById ? String(existingById.passwordHash) : '');

  const record = {
    teacherId: existingById ? existingById.teacherId : ('TCH-' + Utilities.getUuid().slice(0, 8).toUpperCase()),
    username: cleanUsername,
    passwordHash: passwordHash,
    fullName: String(t.fullName).trim(),
    assignedSubjectsJson: JSON.stringify(Array.isArray(t.assignedSubjects) && t.assignedSubjects.length ? t.assignedSubjects : ['*']),
    assignedClassesJson: JSON.stringify(Array.isArray(t.assignedClasses) && t.assignedClasses.length ? t.assignedClasses : ['*']),
    active: t.active !== false ? 'true' : 'false',
    createdAt: existingById ? String(existingById.createdAt || nowIso_()) : nowIso_(),
    updatedAt: nowIso_(),
  };

  if (existingById) updateRowByIndex_(sheet, existingById._rowIndex, record);
  else appendRowObject_(sheet, record);

  return { ok: true, teachers: getTeachersSanitized_(), serverTime: nowIso_() };
}

function handleAdminDeleteTeacher_(body) {
  requireSession_(body.adminToken, true);
  const teacherId = String(body.teacherId || '');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.TEACHERS);
  const rows = readTable_(sheet);
  const existing = rows.find(function (r) { return r.teacherId === teacherId; });
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  sheet.deleteRow(existing._rowIndex);
  return { ok: true, teachers: getTeachersSanitized_(), serverTime: nowIso_() };
}

function handleAdminClearLogs_(body) {
  const session = requireSession_(body.adminToken, false);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.LOGS);
  if (!sheet || sheet.getLastRow() <= 1) {
    return { ok: true, logs: [], serverTime: nowIso_() };
  }
  if (session.role === 'admin' || session.assignedClasses.indexOf('*') !== -1) {
    sheet.deleteRows(2, sheet.getLastRow() - 1);
    return { ok: true, logs: [], serverTime: nowIso_() };
  }
  const rows = readTable_(sheet);
  for (var i = rows.length - 1; i >= 0; i--) {
    if (session.assignedClasses.indexOf(rows[i].className) !== -1) {
      sheet.deleteRow(rows[i]._rowIndex);
    }
  }
  return { ok: true, logs: [], serverTime: nowIso_() };
}

// ======================= QUESTIONS HELPERS =======================

function getAllQuestions_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('all_questions_v2');
  if (cached) {
    try { return JSON.parse(cached); } catch (_) {}
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const list = readTable_(sheet).map(parseQuestionRow_).sort(function (a, b) {
    if (a.subjectId !== b.subjectId) return a.subjectId.localeCompare(b.subjectId);
    if (a.grade !== b.grade) return a.grade.localeCompare(b.grade);
    if (a.assessmentType !== b.assessmentType) return a.assessmentType.localeCompare(b.assessmentType);
    if (a.variant !== b.variant) return a.variant.localeCompare(b.variant);
    return a.order - b.order;
  });
  try { cache.put('all_questions_v2', JSON.stringify(list), 300); } catch (_) {}
  return list;
}

function getQuestionsFor_(assessmentType, variant, subjectId, grade) {
  const targetSub = String(subjectId || 'informatics');
  const targetGrade = String(grade || '10');
  const all = getAllQuestions_().filter(function (q) {
    return q.assessmentType === assessmentType &&
      q.variant === variant &&
      (q.subjectId || 'informatics') === targetSub;
  });
  const exact = all.filter(function (q) { return String(q.grade || '10') === targetGrade; });
  if (exact.length > 0) return exact;
  return all.filter(function (q) { return String(q.grade) === 'ALL'; });
}

function parseQuestionRow_(r) {
  return {
    id: r.id,
    subjectId: String(r.subjectId || 'informatics'),
    grade: String(r.grade || '10'),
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
    appendRowObject_(sheet, formatQuestionRecord_(q));
  });
}

function seedMissingDefaultQuestions_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.QUESTIONS);
  const existingIds = {};
  readTable_(sheet).forEach(function (r) {
    existingIds[String(r.id)] = true;
  });
  const bank = getDefaultQuestionsBank_();
  bank.forEach(function (q) {
    if (!existingIds[q.id]) {
      appendRowObject_(sheet, formatQuestionRecord_(q));
    }
  });
}

function formatQuestionRecord_(q) {
  return {
    id: q.id,
    subjectId: q.subjectId || 'informatics',
    grade: q.grade || '10',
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
  };
}

function getDefaultQuestionsBank_() {
  const bjb = getDefaultBjbQuestions_();
  const tjb1 = getDefaultTjbVariant1Questions_();
  const tjb2 = getDefaultTjbVariant2Questions_();
  const physTjb1 = getDefaultPhysics11TjbVariant1Questions_();
  const physTjb2 = getDefaultPhysics11TjbVariant2Questions_();
  const physBjb = getDefaultPhysics11BjbQuestions_();
  return bjb.concat(tjb1, tjb2, physTjb1, physTjb2, physBjb);
}

/**
 * 10-сынып БЖБ — C:\Users\Dell\Desktop\10class\10class.docx негізінде 1-ге 1 жасалған.
 * Құрылымы: 1-бөлім тест (8 балл) + 2-бөлім қысқа жауап (4 балл) +
 * 3-бөлім код талдау (6 балл) + 4-бөлім Python практика (12 балл) = 30 балл, 40 минут.
 */
function getDefaultBjbQuestions_() {
  return [
    // --- 1-бөлім. Тест тапсырмалары (8 x 1 = 8 балл) ---
    {
      id: 'BJB-I-Q1', assessmentType: 'BJB', variant: 'I', order: 1, type: 'single',
      topicKk: '1-бөлім. Рекурсия', topicRu: 'Раздел 1. Рекурсия',
      promptKk: '1. Рекурсия дегеніміз не?',
      promptRu: '1. Что такое рекурсия?',
      optionsKk: [
        'Бір команданы шартсыз қайталау',
        'Функцияның өзін-өзі шақыруы',
        'Тізімді өсу ретімен орналастыру',
        'Айнымалыны экранға шығару',
      ],
      optionsRu: [
        'Безусловное повторение одной команды',
        'Вызов функцией самой себя',
        'Упорядочивание списка по возрастанию',
        'Вывод переменной на экран',
      ],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — Функцияның өзін-өзі шақыруы.',
      explanationRu: 'Правильный ответ: B — Вызов функцией самой себя.',
    },
    {
      id: 'BJB-I-Q2', assessmentType: 'BJB', variant: 'I', order: 2, type: 'single',
      topicKk: '1-бөлім. Рекурсия', topicRu: 'Раздел 1. Рекурсия',
      promptKk: '2. Рекурсивті функциядағы базалық жағдайдың (тоқтау шартының) негізгі қызметі қандай?',
      promptRu: '2. Какова основная функция базового случая (условия остановки) в рекурсивной функции?',
      optionsKk: [
        'Бағдарламаны жылдамдату',
        'Функцияны шексіз шақыру',
        'Рекурсияны тоқтату',
        'Тізімді сұрыптау',
      ],
      optionsRu: [
        'Ускорить выполнение программы',
        'Бесконечно вызывать функцию',
        'Остановить рекурсию',
        'Отсортировать список',
      ],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: C — Рекурсияны тоқтату.',
      explanationRu: 'Правильный ответ: C — Остановить рекурсию.',
    },
    {
      id: 'BJB-I-Q3', assessmentType: 'BJB', variant: 'I', order: 3, type: 'single',
      topicKk: '1-бөлім. Python / Рекурсия', topicRu: 'Раздел 1. Python / Рекурсия',
      promptKk: '3. Төмендегі кодтың нәтижесі қандай?',
      promptRu: '3. Каков результат выполнения следующего кода?',
      codeSnippet: 'def f(n):\n    if n == 0:\n        return 0\n    return n + f(n - 1)\n\nprint(f(3))',
      optionsKk: ['3', '6', '9', '12'],
      optionsRu: ['3', '6', '9', '12'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'f(3) = 3 + f(2) = 3 + 2 + f(1) = 3 + 2 + 1 + f(0) = 6.',
      explanationRu: 'f(3) = 3 + f(2) = 3 + 2 + f(1) = 3 + 2 + 1 + f(0) = 6.',
    },
    {
      id: 'BJB-I-Q4', assessmentType: 'BJB', variant: 'I', order: 4, type: 'single',
      topicKk: '1-бөлім. Сұрыптау алгоритмдері', topicRu: 'Раздел 1. Алгоритмы сортировки',
      promptKk: '4. Көпіршік (Bubble sort) сұрыптауында қандай әрекет орындалады?',
      promptRu: '4. Какое действие выполняется в пузырьковой сортировке (Bubble sort)?',
      optionsKk: [
        'Көршілес элементтер салыстырылып, қажет болса орын ауыстырады',
        'Ең кіші элемент бірден соңына жіберіледі',
        'Элементтер кездейсоқ ауысады',
        'Тізім тек бір рет оқылады',
      ],
      optionsRu: [
        'Сравниваются соседние элементы и при необходимости меняются местами',
        'Наименьший элемент сразу отправляется в конец',
        'Элементы переставляются случайным образом',
        'Список считывается только один раз',
      ],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — көршілес элементтер салыстырылып, қажет болса орындары ауысады.',
      explanationRu: 'Правильный ответ: A — соседние элементы сравниваются и при необходимости меняются местами.',
    },
    {
      id: 'BJB-I-Q5', assessmentType: 'BJB', variant: 'I', order: 5, type: 'single',
      topicKk: '1-бөлім. Сұрыптау алгоритмдері', topicRu: 'Раздел 1. Алгоритмы сортировки',
      promptKk: '5. Таңдау арқылы сұрыптау (Selection sort) алгоритмінің негізгі қадамы қандай?',
      promptRu: '5. Каков основной шаг алгоритма сортировки выбором (Selection sort)?',
      optionsKk: [
        'Көршілес элементтерді ғана ауыстыру',
        'Әр қадамда реттелмеген бөліктен ең кіші элементті таңдау',
        'Тізімді екіге бөліп, біріктіру',
        'Элементтерді кері ретпен шығару',
      ],
      optionsRu: [
        'Менять местами только соседние элементы',
        'На каждом шаге выбирать минимальный элемент из неотсортированной части',
        'Делить список пополам и объединять части',
        'Выводить элементы в обратном порядке',
      ],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — реттелмеген бөліктен ең кіші элемент таңдалады.',
      explanationRu: 'Правильный ответ: B — выбирается наименьший элемент из неотсортированной части.',
    },
    {
      id: 'BJB-I-Q6', assessmentType: 'BJB', variant: 'I', order: 6, type: 'single',
      topicKk: '1-бөлім. Сұрыптау', topicRu: 'Раздел 1. Сортировка',
      promptKk: '6. [7, 2, 5, 1] тізімін өсу ретімен сұрыптағандағы нәтиже қайсы?',
      promptRu: '6. Каков результат сортировки списка [7, 2, 5, 1] по возрастанию?',
      optionsKk: ['[7, 5, 2, 1]', '[1, 2, 5, 7]', '[2, 1, 5, 7]', '[1, 5, 2, 7]'],
      optionsRu: ['[7, 5, 2, 1]', '[1, 2, 5, 7]', '[2, 1, 5, 7]', '[1, 5, 2, 7]'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — [1, 2, 5, 7].',
      explanationRu: 'Правильный ответ: B — [1, 2, 5, 7].',
    },
    {
      id: 'BJB-I-Q7', assessmentType: 'BJB', variant: 'I', order: 7, type: 'single',
      topicKk: '1-бөлім. Python', topicRu: 'Раздел 1. Python',
      promptKk: '7. Python тіліндегі sorted(a) функциясы не қайтарады?',
      promptRu: '7. Что возвращает функция sorted(a) в Python?',
      optionsKk: [
        'Сұрыпталған жаңа тізім',
        'Бастапқы тізімнің ұзындығын',
        'Ең үлкен элементті',
        'Әрқашан None мәнін',
      ],
      optionsRu: [
        'Новый отсортированный список',
        'Длину исходного списка',
        'Наибольший элемент',
        'Всегда значение None',
      ],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — sorted(a) жаңа сұрыпталған тізім қайтарады.',
      explanationRu: 'Правильный ответ: A — sorted(a) возвращает новый отсортированный список.',
    },
    {
      id: 'BJB-I-Q8', assessmentType: 'BJB', variant: 'I', order: 8, type: 'single',
      topicKk: '1-бөлім. Python', topicRu: 'Раздел 1. Python',
      promptKk: '8. Python тіліндегі a.sort() әдісі не істейді?',
      promptRu: '8. Что делает метод a.sort() в Python?',
      optionsKk: [
        'Жаңа тізім жасайды, бастапқысына тимейді',
        'Бастапқы тізімді орнында сұрыптайды',
        'Тізім элементтерін жояды',
        'Тізімді мәтінге айналдырады',
      ],
      optionsRu: [
        'Создаёт новый список, не меняя исходный',
        'Сортирует исходный список на месте',
        'Удаляет элементы списка',
        'Преобразует список в строку',
      ],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — бастапқы тізімді орнында сұрыптайды.',
      explanationRu: 'Правильный ответ: B — сортирует исходный список на месте.',
    },

    // --- 2-бөлім. Қысқаша жауап беріңіз (4 x 1 = 4 балл) ---
    {
      id: 'BJB-I-Q9', assessmentType: 'BJB', variant: 'I', order: 9, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '9. Рекурсивті функция дегеніміз не? Өз сөзіңізбен жазыңыз.',
      promptRu: '9. Что такое рекурсивная функция? Напишите своими словами.',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Функцияның өз денесінен өзін қайта шақыруы.',
      explanationRu: 'Пример ответа: Функция, которая вызывает саму себя из собственного тела.',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'BJB-I-Q10', assessmentType: 'BJB', variant: 'I', order: 10, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '10. Рекурсивті функцияда тоқтау шарты көрсетілмесе, қандай мәселе туындауы мүмкін?',
      promptRu: '10. Какая проблема может возникнуть, если в рекурсивной функции не указано условие остановки?',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Шексіз рекурсия туындап, шақырулар стегі толып, RecursionError қатесі пайда болуы мүмкін.',
      explanationRu: 'Пример ответа: Возникает бесконечная рекурсия, переполняется стек вызовов (RecursionError).',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'BJB-I-Q11', assessmentType: 'BJB', variant: 'I', order: 11, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '11. Сұрыптау алгоритмінің мақсаты қандай?',
      promptRu: '11. Какова цель алгоритма сортировки?',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Элементтерді белгілі бір ретпен (өсу немесе кему ретімен) орналастыру.',
      explanationRu: 'Пример ответа: Упорядочить элементы в определённом порядке (по возрастанию или убыванию).',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'BJB-I-Q12', assessmentType: 'BJB', variant: 'I', order: 12, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '12. sorted(a) пен a.sort() командаларының бір айырмашылығын жазыңыз.',
      promptRu: '12. Укажите одно отличие между командами sorted(a) и a.sort().',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: sorted(a) жаңа сұрыпталған тізім қайтарады; a.sort() бастапқы тізімді орнында өзгертеді.',
      explanationRu: 'Пример ответа: sorted(a) возвращает новый отсортированный список; a.sort() изменяет исходный список на месте.',
      placeholderKk: 'Айырмашылығын жазыңыз...', placeholderRu: 'Опишите отличие...',
    },

    // --- 3-бөлім. Кодты талдау (3 + 3 = 6 балл) ---
    {
      id: 'BJB-I-Q13A', assessmentType: 'BJB', variant: 'I', order: 13, type: 'code_output',
      topicKk: '3-бөлім. Кодты талдау (13а)', topicRu: 'Раздел 3. Анализ кода (13а)',
      promptKk: '13-тапсырма (а). Берілген код орындалғанда экранға шығатын нәтижені жазыңыз (тек сан):',
      promptRu: 'Задание 13 (а). Запишите результат, который выведет на экран следующий код (только число):',
      codeSnippet: 'def total(n):\n    if n == 0:\n        return 0\n    return n + total(n - 1)\n\nprint(total(4))',
      correctAnswer: ['10'], points: 1, manualReview: false,
      explanationKk: 'total(4) = 4 + 3 + 2 + 1 + 0 = 10.',
      explanationRu: 'total(4) = 4 + 3 + 2 + 1 + 0 = 10.',
      placeholderKk: 'Мысалы: 10', placeholderRu: 'Например: 10',
    },
    {
      id: 'BJB-I-Q13B', assessmentType: 'BJB', variant: 'I', order: 14, type: 'open_explanation',
      topicKk: '3-бөлім. Кодты талдау (13ә)', topicRu: 'Раздел 3. Анализ кода (13ә)',
      promptKk: '13-тапсырма (ә). total(4) функциясы total(0) шақыруына дейін қандай мәндермен шақырылады?',
      promptRu: 'Задание 13 (б). С какими значениями вызывается функция total(4) до вызова total(0)?',
      codeSnippet: 'def total(n):\n    if n == 0:\n        return 0\n    return n + total(n - 1)\n\nprint(total(4))',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: total(4), total(3), total(2), total(1), total(0).',
      explanationRu: 'Пример ответа: total(4), total(3), total(2), total(1), total(0).',
      placeholderKk: 'Мысалы: total(4), total(3), ...', placeholderRu: 'Например: total(4), total(3), ...',
    },
    {
      id: 'BJB-I-Q13C', assessmentType: 'BJB', variant: 'I', order: 15, type: 'open_explanation',
      topicKk: '3-бөлім. Кодты талдау (13б)', topicRu: 'Раздел 3. Анализ кода (13б)',
      promptKk: '13-тапсырма (б). Бұл функцияның тоқтау шарты (базалық жағдайы) қай жолда берілген?',
      promptRu: 'Задание 13 (в). В какой строке указано условие остановки (базовый случай) этой функции?',
      codeSnippet: 'def total(n):\n    if n == 0:\n        return 0\n    return n + total(n - 1)\n\nprint(total(4))',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: if n == 0: return 0 жолы (2–3 жолдар).',
      explanationRu: 'Пример ответа: строка if n == 0: return 0 (строки 2–3).',
      placeholderKk: 'Жолды немесе шартты жазыңыз...', placeholderRu: 'Укажите строку или условие...',
    },
    {
      id: 'BJB-I-Q14', assessmentType: 'BJB', variant: 'I', order: 16, type: 'code_output',
      topicKk: '3-бөлім. Көпіршік сұрыптау', topicRu: 'Раздел 3. Пузырьковая сортировка',
      promptKk: '14-тапсырма. Берілген тізімге өсу ретімен көпіршік сұрыптаудың БІР толық өтімін орындаңыз. Бір өтімде тізімнің басынан соңына дейін көршілес элементтер салыстырылады. Бір өтімнен кейінгі тізім қандай болады?',
      promptRu: 'Задание 14. Выполните ОДИН полный проход пузырьковой сортировки по возрастанию. Каким станет список после одного прохода?',
      codeSnippet: 'a = [5, 2, 4, 1]\n# Бір толық өтімнен кейінгі тізім қандай болады?',
      correctAnswer: ['[2, 4, 1, 5]'], points: 3, manualReview: false,
      explanationKk: '5 пен 2 → [2, 5, 4, 1]; 5 пен 4 → [2, 4, 5, 1]; 5 пен 1 → [2, 4, 1, 5].',
      explanationRu: '5 и 2 → [2, 5, 4, 1]; 5 и 4 → [2, 4, 5, 1]; 5 и 1 → [2, 4, 1, 5].',
      placeholderKk: 'Мысалы: [2, 4, 1, 5]', placeholderRu: 'Например: [2, 4, 1, 5]',
    },

    // --- 4-бөлім. Практикалық программалау есептері (5 + 7 = 12 балл) ---
    {
      id: 'BJB-I-Q15', assessmentType: 'BJB', variant: 'I', order: 17, type: 'code_write',
      topicKk: '4-бөлім. Рекурсия (Python)', topicRu: 'Раздел 4. Рекурсия (Python)',
      promptKk: '15-тапсырма. n натурал саны берілген. 1-ден n-ге дейінгі бүтін сандардың қосындысын рекурсивті функция арқылы есептейтін Python бағдарламасын жазыңыз. Бағдарламада функцияның тоқтау шарты міндетті түрде болуы керек. Мысалы: n = 5 → 15.',
      promptRu: 'Задание 15. Дано натуральное число n. Напишите программу на Python, которая вычисляет сумму целых чисел от 1 до n с помощью рекурсивной функции. Обязательно укажите условие остановки. Пример: n = 5 → 15.',
      correctAnswer: '', points: 5, manualReview: true,
      explanationKk: 'Үлгі шешім:\ndef sum_n(n):\n    if n == 0:\n        return 0\n    return n + sum_n(n - 1)\nn = int(input("n = "))\nprint(sum_n(n))',
      explanationRu: 'Пример решения:\ndef sum_n(n):\n    if n == 0:\n        return 0\n    return n + sum_n(n - 1)\nn = int(input("n = "))\nprint(sum_n(n))',
      placeholderKk: 'def sum_n(n):\n    if n == 0:\n        return 0\n    ...', placeholderRu: 'def sum_n(n):\n    if n == 0:\n        return 0\n    ...',
    },
    {
      id: 'BJB-I-Q16', assessmentType: 'BJB', variant: 'I', order: 18, type: 'code_write',
      topicKk: '4-бөлім. Сұрыптау (Python)', topicRu: 'Раздел 4. Сортировка (Python)',
      promptKk: '16-тапсырма. Берілген [8, 3, 6, 1, 5] тізімін көпіршік сұрыптау (Bubble sort) алгоритмі арқылы өсу ретімен орналастырыңыз. Дайын sort() немесе sorted() әдістерін қолдануға болмайды. Бағдарлама соңында сұрыпталған тізімді экранға шығарыңыз.',
      promptRu: 'Задание 16. Отсортируйте список [8, 3, 6, 1, 5] по возрастанию с помощью пузырьковой сортировки (Bubble sort). Нельзя использовать встроенные sort() или sorted(). Выведите отсортированный список на экран.',
      correctAnswer: '', points: 7, manualReview: true,
      explanationKk: 'Үлгі шешім:\na = [8, 3, 6, 1, 5]\nn = len(a)\nfor i in range(n - 1):\n    for j in range(n - 1 - i):\n        if a[j] > a[j + 1]:\n            a[j], a[j + 1] = a[j + 1], a[j]\nprint(a)  # [1, 3, 5, 6, 8]',
      explanationRu: 'Пример решения:\na = [8, 3, 6, 1, 5]\nn = len(a)\nfor i in range(n - 1):\n    for j in range(n - 1 - i):\n        if a[j] > a[j + 1]:\n            a[j], a[j + 1] = a[j + 1], a[j]\nprint(a)  # [1, 3, 5, 6, 8]',
      placeholderKk: 'a = [8, 3, 6, 1, 5]\nn = len(a)\n...', placeholderRu: 'a = [8, 3, 6, 1, 5]\nn = len(a)\n...',
    },
  ];
}

/**
 * 10-сынып ТЖБ — I НҰСҚА (18 тапсырма, 30 балл, 40 минут).
 * 10class.docx құрылымы мен бағалау дескрипторларына толық сәйкес.
 */
function getDefaultTjbVariant1Questions_() {
  return getDefaultBjbQuestions_().map(function (q) {
    return mergeObjects_(q, {
      id: q.id.replace('BJB-I-', 'TJB-I-'),
      assessmentType: 'TJB',
      variant: 'I',
    });
  });
}

/**
 * 10-сынып ТЖБ — II НҰСҚА (18 тапсырма, 30 балл, 40 минут).
 * I нұсқамен құрылымы, сұрақ саны, балы және қиындығы бірдей,
 * бірақ мәндері, кодтары және жауап нұсқалары әртүрлі.
 */
function getDefaultTjbVariant2Questions_() {
  return [
    // --- 1-бөлім. Тест тапсырмалары (8 x 1 = 8 балл) ---
    {
      id: 'TJB-II-Q1', assessmentType: 'TJB', variant: 'II', order: 1, type: 'single',
      topicKk: '1-бөлім. Рекурсия', topicRu: 'Раздел 1. Рекурсия',
      promptKk: '1. Функцияның өз ішінен өзін-өзі қайта шақыру тәсілі қалай аталады?',
      promptRu: '1. Как называется способ решения задачи, при котором функция вызывает саму себя?',
      optionsKk: ['Сұрыптау', 'Итерация', 'Рекурсия', 'Синхрондау'],
      optionsRu: ['Сортировка', 'Итерация', 'Рекурсия', 'Синхронизация'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: C — Рекурсия.',
      explanationRu: 'Правильный ответ: C — Рекурсия.',
    },
    {
      id: 'TJB-II-Q2', assessmentType: 'TJB', variant: 'II', order: 2, type: 'single',
      topicKk: '1-бөлім. Рекурсия', topicRu: 'Раздел 1. Рекурсия',
      promptKk: '2. Python тілінде рекурсия шексіз жалғасып кетсе қандай қате шығады?',
      promptRu: '2. Какая ошибка возникает в Python при бесконечной рекурсии?',
      optionsKk: ['ValueError', 'RecursionError', 'IndexError', 'TypeError'],
      optionsRu: ['ValueError', 'RecursionError', 'IndexError', 'TypeError'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — RecursionError.',
      explanationRu: 'Правильный ответ: B — RecursionError.',
    },
    {
      id: 'TJB-II-Q3', assessmentType: 'TJB', variant: 'II', order: 3, type: 'single',
      topicKk: '1-бөлім. Python / Рекурсия', topicRu: 'Раздел 1. Python / Рекурсия',
      promptKk: '3. Төмендегі кодтың нәтижесі қандай?',
      promptRu: '3. Каков результат выполнения следующего кода?',
      codeSnippet: 'def g(n):\n    if n <= 1:\n        return 1\n    return n * g(n - 1)\n\nprint(g(4))',
      optionsKk: ['12', '16', '24', '10'],
      optionsRu: ['12', '16', '24', '10'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'g(4) = 4 * 3 * 2 * 1 = 24.',
      explanationRu: 'g(4) = 4 * 3 * 2 * 1 = 24.',
    },
    {
      id: 'TJB-II-Q4', assessmentType: 'TJB', variant: 'II', order: 4, type: 'single',
      topicKk: '1-бөлім. Сұрыптау алгоритмдері', topicRu: 'Раздел 1. Алгоритмы сортировки',
      promptKk: '4. Өсу ретімен көпіршік сұрыптаудың (Bubble sort) бірінші толық өтімінен кейін тізімнің соңына қандай элемент түседі?',
      promptRu: '4. Какой элемент окажется в конце списка после первого полного прохода пузырьковой сортировки по возрастанию?',
      optionsKk: ['Орташа элемент', 'Ең кіші элемент', 'Екінші элемент', 'Ең үлкен элемент'],
      optionsRu: ['Средний элемент', 'Наименьший элемент', 'Второй элемент', 'Наибольший элемент'],
      correctAnswer: 3, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: D — Ең үлкен элемент соңына жылжиды.',
      explanationRu: 'Правильный ответ: D — Наибольший элемент перемещается в конец.',
    },
    {
      id: 'TJB-II-Q5', assessmentType: 'TJB', variant: 'II', order: 5, type: 'single',
      topicKk: '1-бөлім. Сұрыптау алгоритмдері', topicRu: 'Раздел 1. Алгоритмы сортировки',
      promptKk: '5. Кірістіру арқылы сұрыптау (Insertion sort) қалай жұмыс істейді?',
      promptRu: '5. Как работает сортировка вставками (Insertion sort)?',
      optionsKk: [
        'Әр жаңа элементті алдыңғы сұрыпталған бөліктегі өз орнына орналастырады',
        'Тізімді кездейсоқ араластырады',
        'Ең үлкен элементті өшіріп отырады',
        'Тек жұп индексті элементтерді салыстырады',
      ],
      optionsRu: [
        'Вставляет каждый новый элемент на своё место в уже отсортированную часть',
        'Случайно перемешивает список',
        'Удаляет наибольший элемент',
        'Сравнивает только элементы с чётными индексами',
      ],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — әр элемент сұрыпталған бөліктегі орнына кірістіріледі.',
      explanationRu: 'Правильный ответ: A — каждый элемент вставляется на нужное место.',
    },
    {
      id: 'TJB-II-Q6', assessmentType: 'TJB', variant: 'II', order: 6, type: 'single',
      topicKk: '1-бөлім. Сұрыптау', topicRu: 'Раздел 1. Сортировка',
      promptKk: '6. [9, 3, 6, 2] тізімін кему ретімен сұрыптағандағы нәтиже қайсы?',
      promptRu: '6. Каков результат сортировки списка [9, 3, 6, 2] по убыванию?',
      optionsKk: ['[2, 3, 6, 9]', '[9, 6, 3, 2]', '[9, 3, 6, 2]', '[6, 9, 3, 2]'],
      optionsRu: ['[2, 3, 6, 9]', '[9, 6, 3, 2]', '[9, 3, 6, 2]', '[6, 9, 3, 2]'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — [9, 6, 3, 2].',
      explanationRu: 'Правильный ответ: B — [9, 6, 3, 2].',
    },
    {
      id: 'TJB-II-Q7', assessmentType: 'TJB', variant: 'II', order: 7, type: 'single',
      topicKk: '1-бөлім. Python', topicRu: 'Раздел 1. Python',
      promptKk: '7. Python тіліндегі sorted(b, reverse=True) командасы не істейді?',
      promptRu: '7. Что делает команда sorted(b, reverse=True) в Python?',
      optionsKk: [
        'b тізімін өсу ретімен орнында сұрыптайды',
        'b тізімінен кему ретімен сұрыпталған жаңа тізім қайтарады',
        'b тізімінің бірінші элементін өшіреді',
        'Тізімнің қосындысын табады',
      ],
      optionsRu: [
        'Сортирует b по возрастанию на месте',
        'Возвращает новый список, отсортированный по убыванию',
        'Удаляет первый элемент списка b',
        'Находит сумму элементов списка',
      ],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — кему ретімен сұрыпталған жаңа тізім қайтарады.',
      explanationRu: 'Правильный ответ: B — возвращает новый список, отсортированный по убыванию.',
    },
    {
      id: 'TJB-II-Q8', assessmentType: 'TJB', variant: 'II', order: 8, type: 'single',
      topicKk: '1-бөлім. Python', topicRu: 'Раздел 1. Python',
      promptKk: '8. print(b.sort()) командасы экранға қандай мән шығарады?',
      promptRu: '8. Какое значение выведет на экран команда print(b.sort())?',
      optionsKk: ['Сұрыпталған тізімді', '0', 'None', 'Тізімнің ұзындығын'],
      optionsRu: ['Отсортированный список', '0', 'None', 'Длину списка'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'b.sort() тізімді орнында өзгертіп, әрқашан None қайтарады.',
      explanationRu: 'b.sort() сортирует список на месте и всегда возвращает None.',
    },

    // --- 2-бөлім. Қысқаша жауап беріңіз (4 x 1 = 4 балл) ---
    {
      id: 'TJB-II-Q9', assessmentType: 'TJB', variant: 'II', order: 9, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '9. Рекурсивті функциядағы базалық жағдай дегеніміз не? Өз сөзіңізбен жазыңыз.',
      promptRu: '9. Что такое базовый случай в рекурсивной функции? Напишите своими словами.',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Рекурсияны тоқтатып, дайын нәтиже қайтаратын ең қарапайым шарт.',
      explanationRu: 'Пример ответа: Простейшее условие, при котором рекурсия останавливается.',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'TJB-II-Q10', assessmentType: 'TJB', variant: 'II', order: 10, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '10. Рекурсия мен цикл (for/while) арасындағы бір негізгі айырмашылықты жазыңыз.',
      promptRu: '10. Укажите одно основное отличие между рекурсией и циклом (for/while).',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Рекурсия функцияны қайта шақыру арқылы стекті пайдаланады, ал цикл шарт орындалғанша бір блокты қайталайды.',
      explanationRu: 'Пример ответа: Рекурсия вызывает саму себя и использует стек вызовов, а цикл повторяет блок кода по условию.',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'TJB-II-Q11', assessmentType: 'TJB', variant: 'II', order: 11, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '11. Өсу ретімен және кему ретімен сұрыптаудың айырмашылығы қандай?',
      promptRu: '11. В чём разница между сортировкой по возрастанию и по убыванию?',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: Өсу ретінде кішіден үлкенге, кему ретінде үлкеннен кішіге қарай орналасады.',
      explanationRu: 'Пример ответа: По возрастанию — от меньшего к большему, по убыванию — от большего к меньшему.',
      placeholderKk: 'Жауабыңызды қысқаша жазыңыз...', placeholderRu: 'Напишите краткий ответ...',
    },
    {
      id: 'TJB-II-Q12', assessmentType: 'TJB', variant: 'II', order: 12, type: 'open_explanation',
      topicKk: '2-бөлім. Қысқаша жауап', topicRu: 'Раздел 2. Краткий ответ',
      promptKk: '12. Бастапқы тізімді өзгертпей сақтап қалу қажет болса, sorted(a) немесе a.sort() командаларының қайсысын таңдар едіңіз? Неліктен?',
      promptRu: '12. Какую команду (sorted(a) или a.sort()) выбрать, если нужно сохранить исходный список без изменений? Почему?',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: sorted(a), себебі ол жаңа сұрыпталған тізім қайтарып, бастапқы тізімді өзгертпейді.',
      explanationRu: 'Пример ответа: sorted(a), так как она возвращает новый список и не изменяет исходный.',
      placeholderKk: 'Жауабыңызды жазыңыз...', placeholderRu: 'Напишите ваш ответ...',
    },

    // --- 3-бөлім. Кодты талдау (3 + 3 = 6 балл) ---
    {
      id: 'TJB-II-Q13A', assessmentType: 'TJB', variant: 'II', order: 13, type: 'code_output',
      topicKk: '3-бөлім. Кодты талдау (13а)', topicRu: 'Раздел 3. Анализ кода (13а)',
      promptKk: '13-тапсырма (а). Берілген код орындалғанда экранға шығатын нәтижені жазыңыз (тек сан):',
      promptRu: 'Задание 13 (а). Запишите результат, который выведет на экран следующий код (только число):',
      codeSnippet: 'def calc(n):\n    if n == 0:\n        return 0\n    return n + calc(n - 1)\n\nprint(calc(5))',
      correctAnswer: ['15'], points: 1, manualReview: false,
      explanationKk: 'calc(5) = 5 + 4 + 3 + 2 + 1 + 0 = 15.',
      explanationRu: 'calc(5) = 5 + 4 + 3 + 2 + 1 + 0 = 15.',
      placeholderKk: 'Мысалы: 15', placeholderRu: 'Например: 15',
    },
    {
      id: 'TJB-II-Q13B', assessmentType: 'TJB', variant: 'II', order: 14, type: 'open_explanation',
      topicKk: '3-бөлім. Кодты талдау (13ә)', topicRu: 'Раздел 3. Анализ кода (13ә)',
      promptKk: '13-тапсырма (ә). calc(5) функциясы calc(0) шақыруына дейін қандай мәндермен шақырылады?',
      promptRu: 'Задание 13 (б). С какими значениями вызывается функция calc(5) до вызова calc(0)?',
      codeSnippet: 'def calc(n):\n    if n == 0:\n        return 0\n    return n + calc(n - 1)\n\nprint(calc(5))',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: calc(5), calc(4), calc(3), calc(2), calc(1), calc(0).',
      explanationRu: 'Пример ответа: calc(5), calc(4), calc(3), calc(2), calc(1), calc(0).',
      placeholderKk: 'Мысалы: calc(5), calc(4), ...', placeholderRu: 'Например: calc(5), calc(4), ...',
    },
    {
      id: 'TJB-II-Q13C', assessmentType: 'TJB', variant: 'II', order: 15, type: 'open_explanation',
      topicKk: '3-бөлім. Кодты талдау (13б)', topicRu: 'Раздел 3. Анализ кода (13б)',
      promptKk: '13-тапсырма (б). Бұл функцияның тоқтау шарты (базалық жағдайы) қай жолда берілген?',
      promptRu: 'Задание 13 (в). В какой строке указано условие остановки (базовый случай) этой функции?',
      codeSnippet: 'def calc(n):\n    if n == 0:\n        return 0\n    return n + calc(n - 1)\n\nprint(calc(5))',
      correctAnswer: '', points: 1, manualReview: true,
      explanationKk: 'Үлгі жауап: if n == 0: return 0 жолы (2–3 жолдар).',
      explanationRu: 'Пример ответа: строка if n == 0: return 0 (строки 2–3).',
      placeholderKk: 'Жолды немесе шартты жазыңыз...', placeholderRu: 'Укажите строку или условие...',
    },
    {
      id: 'TJB-II-Q14', assessmentType: 'TJB', variant: 'II', order: 16, type: 'code_output',
      topicKk: '3-бөлім. Көпіршік сұрыптау', topicRu: 'Раздел 3. Пузырьковая сортировка',
      promptKk: '14-тапсырма. Берілген тізімге өсу ретімен көпіршік сұрыптаудың БІР толық өтімін орындаңыз. Бір өтімде тізімнің басынан соңына дейін көршілес элементтер салыстырылады. Бір өтімнен кейінгі тізім қандай болады?',
      promptRu: 'Задание 14. Выполните ОДИН полный проход пузырьковой сортировки по возрастанию. Каким станет список после одного прохода?',
      codeSnippet: 'b = [6, 3, 5, 2]\n# Бір толық өтімнен кейінгі тізім қандай болады?',
      correctAnswer: ['[3, 5, 2, 6]'], points: 3, manualReview: false,
      explanationKk: '6 мен 3 → [3, 6, 5, 2]; 6 мен 5 → [3, 5, 6, 2]; 6 мен 2 → [3, 5, 2, 6].',
      explanationRu: '6 и 3 → [3, 6, 5, 2]; 6 и 5 → [3, 5, 6, 2]; 6 и 2 → [3, 5, 2, 6].',
      placeholderKk: 'Мысалы: [3, 5, 2, 6]', placeholderRu: 'Например: [3, 5, 2, 6]',
    },

    // --- 4-бөлім. Практикалық программалау есептері (5 + 7 = 12 балл) ---
    {
      id: 'TJB-II-Q15', assessmentType: 'TJB', variant: 'II', order: 17, type: 'code_write',
      topicKk: '4-бөлім. Рекурсия (Python)', topicRu: 'Раздел 4. Рекурсия (Python)',
      promptKk: '15-тапсырма. n натурал саны берілген. n санының факториалын (n! = 1 * 2 * ... * n) рекурсивті функция арқылы есептейтін Python бағдарламасын жазыңыз. Тоқтау шарты міндетті түрде болуы керек. Мысалы: n = 5 → 120.',
      promptRu: 'Задание 15. Дано натуральное число n. Напишите программу на Python, которая вычисляет факториал n (n! = 1 * 2 * ... * n) с помощью рекурсивной функции. Обязательно укажите условие остановки. Пример: n = 5 → 120.',
      correctAnswer: '', points: 5, manualReview: true,
      explanationKk: 'Үлгі шешім:\ndef fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nn = int(input("n = "))\nprint(fact(n))',
      explanationRu: 'Пример решения:\ndef fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nn = int(input("n = "))\nprint(fact(n))',
      placeholderKk: 'def fact(n):\n    if n <= 1:\n        return 1\n    ...', placeholderRu: 'def fact(n):\n    if n <= 1:\n        return 1\n    ...',
    },
    {
      id: 'TJB-II-Q16', assessmentType: 'TJB', variant: 'II', order: 18, type: 'code_write',
      topicKk: '4-бөлім. Сұрыптау (Python)', topicRu: 'Раздел 4. Сортировка (Python)',
      promptKk: '16-тапсырма. Берілген [9, 2, 7, 4, 1] тізімін көпіршік сұрыптау (Bubble sort) алгоритмі арқылы өсу ретімен орналастырыңыз. Дайын sort() немесе sorted() әдістерін қолдануға болмайды. Бағдарлама соңында сұрыпталған тізімді экранға шығарыңыз.',
      promptRu: 'Задание 16. Отсортируйте список [9, 2, 7, 4, 1] по возрастанию с помощью пузырьковой сортировки (Bubble sort). Нельзя использовать встроенные sort() или sorted(). Выведите отсортированный список на экран.',
      correctAnswer: '', points: 7, manualReview: true,
      explanationKk: 'Үлгі шешім:\nb = [9, 2, 7, 4, 1]\nn = len(b)\nfor i in range(n - 1):\n    for j in range(n - 1 - i):\n        if b[j] > b[j + 1]:\n            b[j], b[j + 1] = b[j + 1], b[j]\nprint(b)  # [1, 2, 4, 7, 9]',
      explanationRu: 'Пример решения:\nb = [9, 2, 7, 4, 1]\nn = len(b)\nfor i in range(n - 1):\n    for j in range(n - 1 - i):\n        if b[j] > b[j + 1]:\n            b[j], b[j + 1] = b[j + 1], b[j]\nprint(b)  # [1, 2, 4, 7, 9]',
      placeholderKk: 'b = [9, 2, 7, 4, 1]\nn = len(b)\n...', placeholderRu: 'b = [9, 2, 7, 4, 1]\nn = len(b)\n...',
    },
  ];
}

/**
 * 11-сынып ФИЗИКА ТЖБ — I НҰСҚА (C:\Users\Dell\Desktop\10class\11Fizika.docx негізінде 1-ге 1).
 * А бөлімі: 10 тест (10 балл) + В бөлімі: 5 құрылымдық есеп (20 балл) = 30 балл.
 */
function getDefaultPhysics11TjbVariant1Questions_() {
  return [
    {
      id: 'PHYS11-TJB-I-Q1', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 1, type: 'single',
      topicKk: 'А бөлімі. Толқындық қозғалыс', topicRu: 'Раздел А. Волновое движение',
      promptKk: '1. Қума толқынның теңдеуі y = 0,04·sin(20πt − 4πx) (м) болса, толқынның ұзындығы (λ) неге тең?',
      promptRu: '1. Уравнение бегущей волны y = 0,04·sin(20πt − 4πx) (м). Чему равна длина волны (λ)?',
      optionsKk: ['0,2 м', '0,5 м', '2 м', '4 м'],
      optionsRu: ['0,2 м', '0,5 м', '2 м', '4 м'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'k = 4π = 2π/λ ⇒ λ = 0,5 м (B).',
      explanationRu: 'k = 4π = 2π/λ ⇒ λ = 0,5 м (B).',
    },
    {
      id: 'PHYS11-TJB-I-Q2', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 2, type: 'single',
      topicKk: 'А бөлімі. Толқындық қозғалыс', topicRu: 'Раздел А. Волновое движение',
      promptKk: '2. Толқын фронтының әрбір нүктесі екінші ретті толқындардың көзі болып табылады деген тұжырым қалай аталады?',
      promptRu: '2. Как называется утверждение о том, что каждая точка волнового фронта является источником вторичных волн?',
      optionsKk: ['Интерференция заңы', 'Гюйгенс принципі', 'Поляризация шарты', 'Дисперсия заңы'],
      optionsRu: ['Закон интерференции', 'Принцип Гюйгенса', 'Условие поляризации', 'Закон дисперсии'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — Гюйгенс принципі.',
      explanationRu: 'Правильный ответ: B — Принцип Гюйгенса.',
    },
    {
      id: 'PHYS11-TJB-I-Q3', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 3, type: 'single',
      topicKk: 'А бөлімі. Тұрғын толқын', topicRu: 'Раздел А. Стоячая волна',
      promptKk: '3. Тұрғын толқынның көршілес екі түйінінің арақашықтығы неге тең?',
      promptRu: '3. Чему равно расстояние между двумя соседними узлами стоячей волны?',
      optionsKk: ['λ', 'λ / 2', 'λ / 4', '2λ'],
      optionsRu: ['λ', 'λ / 2', 'λ / 4', '2λ'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — λ / 2.',
      explanationRu: 'Правильный ответ: B — λ / 2.',
    },
    {
      id: 'PHYS11-TJB-I-Q4', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 4, type: 'single',
      topicKk: 'А бөлімі. Электромагниттік толқындар', topicRu: 'Раздел А. Электромагнитные волны',
      promptKk: '4. Детекторлы радиоқабылдағыштағы диодтың (детектордың) негізгі қызметі қандай?',
      promptRu: '4. Какова основная функция диода (детектора) в детекторном радиоприёмнике?',
      optionsKk: [
        'Электромагниттік толқындарды күшейту',
        'Жоғары жиілілікті модульденген тербелістерді төменгі жиілікті дыбыс тербелісінен бөліп алу',
        'Тербеліс контурын қажетті толқын ұзындығына баптау',
        'Аналогты сигналды сандық сигналға түрлендіру',
      ],
      optionsRu: [
        'Усиление электромагнитных волн',
        'Выделение низкочастотных звуковых колебаний из высокочастотных модулированных',
        'Настройка колебательного контура на нужную длину волны',
        'Преобразование аналогового сигнала в цифровой',
      ],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B.',
      explanationRu: 'Правильный ответ: B.',
    },
    {
      id: 'PHYS11-TJB-I-Q5', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 5, type: 'single',
      topicKk: 'А бөлімі. Электромагниттік толқындар', topicRu: 'Раздел А. Электромагнитные волны',
      promptKk: '5. Аналогты-сандық түрлендіргіш (АСМ/АЦП) қандай қызмет атқарады?',
      promptRu: '5. Какую функцию выполняет аналого-цифровой преобразователь (АЦП)?',
      optionsKk: [
        'Үздіксіз сигналды дискретті (сандық) кодқа айналдырады',
        'Сандық сигналды үздіксіз дыбысқа айналдырады',
        'Радиотолқындарды электр энергиясына айналдырады',
        'Оптикалық сигналды жылуға айналдырады',
      ],
      optionsRu: [
        'Преобразует непрерывный сигнал в дискретный (цифровой) код',
        'Преобразует цифровой сигнал в непрерывный звук',
        'Преобразует радиоволны в электрическую энергию',
        'Преобразует оптический сигнал в тепло',
      ],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A.',
      explanationRu: 'Правильный ответ: A.',
    },
    {
      id: 'PHYS11-TJB-I-Q6', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 6, type: 'single',
      topicKk: 'А бөлімі. Толқындық оптика', topicRu: 'Раздел А. Волновая оптика',
      promptKk: '6. Вакуумдегі жарық жылдамдығы c = 3·10⁸ м/с. Сыну көрсеткіші n = 1,5 болатын шыныдағы жарықтың таралу жылдамдығы қандай?',
      promptRu: '6. Скорость света в вакууме c = 3·10⁸ м/с. Какова скорость распространения света в стекле с показателем преломления n = 1,5?',
      optionsKk: ['4,5·10⁸ м/с', '2·10⁸ м/с', '1,5·10⁸ м/с', '3·10⁸ м/с'],
      optionsRu: ['4,5·10⁸ м/с', '2·10⁸ м/с', '1,5·10⁸ м/с', '3·10⁸ м/с'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'v = c / n = 3·10⁸ / 1,5 = 2·10⁸ м/с (B).',
      explanationRu: 'v = c / n = 3·10⁸ / 1,5 = 2·10⁸ м/с (B).',
    },
    {
      id: 'PHYS11-TJB-I-Q7', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 7, type: 'single',
      topicKk: 'А бөлімі. Поляризация', topicRu: 'Раздел А. Поляризация',
      promptKk: '7. Жарық толқындарының көлденең толқын екендігін дәлелдейтін құбылыс:',
      promptRu: '7. Явление, доказывающее поперечность световых волн:',
      optionsKk: ['Интерференция', 'Дифракция', 'Дисперсия', 'Поляризация'],
      optionsRu: ['Интерференция', 'Дифракция', 'Дисперсия', 'Поляризация'],
      correctAnswer: 3, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: D — Поляризация.',
      explanationRu: 'Правильный ответ: D — Поляризация.',
    },
    {
      id: 'PHYS11-TJB-I-Q8', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 8, type: 'single',
      topicKk: 'А бөлімі. Дисперсия', topicRu: 'Раздел А. Дисперсия',
      promptKk: '8. Ақ жарықтың призма арқылы өткенде спектрлік түстерге жіктелуі қалай аталады?',
      promptRu: '8. Как называется разложение белого света на спектральные цвета при прохождении через призму?',
      optionsKk: ['Дисперсия', 'Поляризация', 'Дифракция', 'Когеренттілік'],
      optionsRu: ['Дисперсия', 'Поляризация', 'Дифракция', 'Когерентность'],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — Дисперсия.',
      explanationRu: 'Правильный ответ: A — Дисперсия.',
    },
    {
      id: 'PHYS11-TJB-I-Q9', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 9, type: 'single',
      topicKk: 'А бөлімі. Интерференция', topicRu: 'Раздел А. Интерференция',
      promptKk: '9. Екі когерентті жарық толқынының жол айырымы Δd = kλ (мұндағы k = 0, 1, 2, …) болғанда қандай құбылыс байқалады?',
      promptRu: '9. Какое явление наблюдается при разности хода двух когерентных световых волн Δd = kλ (k = 0, 1, 2, …)?',
      optionsKk: ['Толық сөну (минимум)', 'Бір-бірін күшейту (максимум)', 'Поляризация', 'Шағылу'],
      optionsRu: ['Полное гашение (минимум)', 'Усиление (максимум)', 'Поляризация', 'Отражение'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — Бір-бірін күшейту (максимум).',
      explanationRu: 'Правильный ответ: B — Усиление (максимум).',
    },
    {
      id: 'PHYS11-TJB-I-Q10', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 10, type: 'single',
      topicKk: 'А бөлімі. Оптикалық байланыс', topicRu: 'Раздел А. Оптическая связь',
      promptKk: '10. Заманауи талшықты-оптикалық байланыс желілерінде ақпарат негізінен қандай физикалық құбылысқа сүйеніп беріледі?',
      promptRu: '10. На каком физическом явлении основана передача информации в современных оптоволоконных линиях связи?',
      optionsKk: ['Жарықтың поляризациясы', 'Жарықтың толық ішкі шағылуы', 'Жарықтың дифракциясы', 'Жарықтың дисперсиясы'],
      optionsRu: ['Поляризация света', 'Полное внутреннее отражение света', 'Дифракция света', 'Дисперсия света'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — Жарықтың толық ішкі шағылуы.',
      explanationRu: 'Правильный ответ: B — Полное внутреннее отражение света.',
    },
    // --- В БӨЛІМІ. Құрылымдық есептер (5 x 4 = 20 балл) ---
    {
      id: 'PHYS11-TJB-I-Q11', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 11, type: 'open_explanation',
      topicKk: 'В бөлімі. 1-есеп (Қума толқын)', topicRu: 'Раздел В. Задача 1 (Бегущая волна)',
      promptKk: '1-есеп (4 балл). Серпімді ортада таралатын қума толқынның теңдеуі: y = 0,06·sin(πt − 0,2πx) (м). Осы толқынның: 1) амплитудасын (A); 2) тербеліс периодын (T); 3) толқын ұзындығын (λ); 4) таралу жылдамдығын (v) толық шешу жолымен табыңыз.',
      promptRu: 'Задача 1 (4 балла). Уравнение бегущей волны: y = 0,06·sin(πt − 0,2πx) (м). Найдите с полным решением: 1) амплитуду (A); 2) период (T); 3) длину волны (λ); 4) скорость (v).',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: '1) A = 0,06 м; 2) ω = π = 2π/T ⇒ T = 2 с; 3) k = 0,2π = 2π/λ ⇒ λ = 10 м; 4) v = λ/T = 10/2 = 5 м/с.',
      explanationRu: '1) A = 0,06 м; 2) ω = π = 2π/T ⇒ T = 2 с; 3) k = 0,2π = 2π/λ ⇒ λ = 10 м; 4) v = λ/T = 10/2 = 5 м/с.',
      placeholderKk: 'Формулаларды, ХБЖ мәндерін және шешу жолын жазыңыз...', placeholderRu: 'Запишите формулы, единицы СИ и решение...',
    },
    {
      id: 'PHYS11-TJB-I-Q12', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 12, type: 'open_explanation',
      topicKk: 'В бөлімі. 2-есеп (Радиобайланыс)', topicRu: 'Раздел В. Задача 2 (Радиосвязь)',
      promptKk: '2-есеп (4 балл). Радиоқабылдағыштың тербелмелі контуры индуктивтілігі L = 0,25 мГн катушкадан және сыйымдылығы C = 100 пФ конденсатордан тұрады. Қабылдағыш қандай толқын ұзындығындағы (λ) радиостанцияны қабылдай алады? (c = 3·10⁸ м/с, π ≈ 3,14).',
      promptRu: 'Задача 2 (4 балла). Колебательный контур приёмника состоит из катушки L = 0,25 мГн и конденсатора C = 100 пФ. На какую длину волны (λ) настроен приёмник? (c = 3·10⁸ м/с, π ≈ 3,14).',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'L = 0,25·10⁻³ Гн, C = 10⁻¹⁰ Ф; λ = 2πc·√(LC) ≈ 297,7 м (≈ 298 м).',
      explanationRu: 'L = 0,25·10⁻³ Гн, C = 10⁻¹⁰ Ф; λ = 2πc·√(LC) ≈ 297,7 м (≈ 298 м).',
      placeholderKk: 'ХБЖ-ға келтіріп, Томсон формуласымен есептеңіз...', placeholderRu: 'Переведите в СИ и вычислите по формуле Томсона...',
    },
    {
      id: 'PHYS11-TJB-I-Q13', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 13, type: 'open_explanation',
      topicKk: 'В бөлімі. 3-есеп (Интерференция)', topicRu: 'Раздел В. Задача 3 (Интерференция)',
      promptKk: '3-есеп (4 балл). Толқын ұзындығы λ = 600 нм монохроматты жарық екі когерентті көзден шығып, экранның M нүктесінде кездеседі. Егер екі сәуленің жол айырымы Δd = 1,5 мкм болса, M нүктесінде максимум әлде минимум байқалатынын есептеп дәлелдеңіз.',
      promptRu: 'Задача 3 (4 балла). Монохроматический свет λ = 600 нм от двух когерентных источников сходится в точке M. При разности хода Δd = 1,5 мкм определите и докажите: в точке M максимум или минимум?',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'Δd / (λ/2) = 1,5 / 0,3 = 5 (тақ сан) немесе Δd = 2,5λ ⇒ M нүктесінде минимум байқалады.',
      explanationRu: 'Δd / (λ/2) = 1,5 / 0,3 = 5 (нечётное) или Δd = 2,5λ ⇒ в точке M минимум.',
      placeholderKk: 'Жол айырымының қатынасын есептеп, қорытынды жасаңыз...', placeholderRu: 'Вычислите отношение разности хода и сделайте вывод...',
    },
    {
      id: 'PHYS11-TJB-I-Q14', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 14, type: 'open_explanation',
      topicKk: 'В бөлімі. 4-есеп (Дифракциялық тор)', topicRu: 'Раздел В. Задача 4 (Дифракционная решётка)',
      promptKk: '4-есеп (4 балл). Периоды d = 2·10⁻⁵ м дифракциялық торға толқын ұзындығы λ = 500 нм жарық нормаль бағытта түседі. Тордан экранға дейінгі қашықтық L = 2 м. Экрандағы орталық максимумнан бірінші ретті (k = 1) максимумға дейінгі қашықтықты (h) табыңыз (sinφ ≈ tanφ = h/L).',
      promptRu: 'Задача 4 (4 балла). На дифракционную решётку d = 2·10⁻⁵ м нормально падает свет λ = 500 нм. Расстояние до экрана L = 2 м. Найдите расстояние (h) от центрального до 1-го максимума (k = 1), sinφ ≈ h/L.',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'd·sinφ = kλ ⇒ h = kλL / d = (1 · 500·10⁻⁹ · 2) / (2·10⁻⁵) = 0,05 м = 5 см.',
      explanationRu: 'd·sinφ = kλ ⇒ h = kλL / d = (1 · 500·10⁻⁹ · 2) / (2·10⁻⁵) = 0,05 м = 5 см.',
      placeholderKk: 'Дифракциялық тор формуласын жазып, h мәнін табыңыз...', placeholderRu: 'Запишите формулу решётки и найдите h...',
    },
    {
      id: 'PHYS11-TJB-I-Q15', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'I', order: 15, type: 'open_explanation',
      topicKk: 'В бөлімі. 5-есеп (Малюс заңы)', topicRu: 'Раздел В. Задача 5 (Закон Малюса)',
      promptKk: '5-есеп (4 балл). Поляризатордан өткен жарықтың интенсивтілігі I₀ = 40 Вт/м². Бұл жарық анализатор арқылы өтеді. Егер поляризатор мен анализатордың өткізу жазықтықтарының арасындағы бұрыш α = 60° болса, анализатордан шыққан жарықтың интенсивтілігін (I) табыңыз.',
      promptRu: 'Задача 5 (4 балла). Интенсивность света после поляризатора I₀ = 40 Вт/м². Угол между плоскостями поляризатора и анализатора α = 60°. Найдите интенсивность (I) на выходе анализатора.',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'I = I₀·cos²α = 40 · (0,5)² = 40 · 0,25 = 10 Вт/м².',
      explanationRu: 'I = I₀·cos²α = 40 · (0,5)² = 40 · 0,25 = 10 Вт/м².',
      placeholderKk: 'Малюс заңы формуласымен есептеңіз...', placeholderRu: 'Вычислите по закону Малюса...',
    },
  ];
}

/**
 * 11-сынып ФИЗИКА ТЖБ — II НҰСҚА (құрылымы мен балы I нұсқамен бірдей: 15 тапсырма, 30 балл).
 */
function getDefaultPhysics11TjbVariant2Questions_() {
  return [
    {
      id: 'PHYS11-TJB-II-Q1', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 1, type: 'single',
      topicKk: 'А бөлімі. Толқындық қозғалыс', topicRu: 'Раздел А. Волновое движение',
      promptKk: '1. Қума толқынның теңдеуі y = 0,05·sin(10πt − 2πx) (м) болса, толқынның ұзындығы (λ) неге тең?',
      promptRu: '1. Уравнение бегущей волны y = 0,05·sin(10πt − 2πx) (м). Чему равна длина волны (λ)?',
      optionsKk: ['0,5 м', '1 м', '2 м', '5 м'],
      optionsRu: ['0,5 м', '1 м', '2 м', '5 м'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'k = 2π = 2π/λ ⇒ λ = 1 м (B).',
      explanationRu: 'k = 2π = 2π/λ ⇒ λ = 1 м (B).',
    },
    {
      id: 'PHYS11-TJB-II-Q2', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 2, type: 'single',
      topicKk: 'А бөлімі. Толқындық қозғалыс', topicRu: 'Раздел А. Волновое движение',
      promptKk: '2. Толқындардың кедергіні орағытып өту құбылысы қалай аталады?',
      promptRu: '2. Как называется явление огибания волнами препятствий?',
      optionsKk: ['Дисперсия', 'Дифракция', 'Поляризация', 'Резонанс'],
      optionsRu: ['Дисперсия', 'Дифракция', 'Поляризация', 'Резонанс'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — Дифракция.',
      explanationRu: 'Правильный ответ: B — Дифракция.',
    },
    {
      id: 'PHYS11-TJB-II-Q3', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 3, type: 'single',
      topicKk: 'А бөлімі. Тұрғын толқын', topicRu: 'Раздел А. Стоячая волна',
      promptKk: '3. Тұрғын толқындағы көршілес түйін мен шоқтың (өркештің) арақашықтығы неге тең?',
      promptRu: '3. Чему равно расстояние между соседними узлом и пучностью стоячей волны?',
      optionsKk: ['λ / 2', 'λ', 'λ / 4', '2λ'],
      optionsRu: ['λ / 2', 'λ', 'λ / 4', '2λ'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: C — λ / 4.',
      explanationRu: 'Правильный ответ: C — λ / 4.',
    },
    {
      id: 'PHYS11-TJB-II-Q4', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 4, type: 'single',
      topicKk: 'А бөлімі. Электромагниттік толқындар', topicRu: 'Раздел А. Электромагнитные волны',
      promptKk: '4. Жоғары жиілікті тасымалдаушы тербелістің амплитудасын дыбыстық жиілік заңымен өзгерту процесі қалай аталады?',
      promptRu: '4. Как называется процесс изменения амплитуды высокочастотных колебаний по закону звуковой частоты?',
      optionsKk: ['Модуляция', 'Детектирлеу', 'Интерференция', 'Дифракция'],
      optionsRu: ['Модуляция', 'Детектирование', 'Интерференция', 'Дифракция'],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — Модуляция.',
      explanationRu: 'Правильный ответ: A — Модуляция.',
    },
    {
      id: 'PHYS11-TJB-II-Q5', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 5, type: 'single',
      topicKk: 'А бөлімі. Электромагниттік толқындар', topicRu: 'Раздел А. Электромагнитные волны',
      promptKk: '5. Сандық сигналды қайтадан үздіксіз аналогты сигналға айналдыратын құрылғы:',
      promptRu: '5. Устройство, преобразующее цифровой сигнал обратно в непрерывный аналоговый сигнал:',
      optionsKk: ['АСМ (АЦП)', 'САМ (ЦАП)', 'Детектор', 'Поляризатор'],
      optionsRu: ['АЦП', 'ЦАП', 'Детектор', 'Поляризатор'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: B — САМ (ЦАП).',
      explanationRu: 'Правильный ответ: B — ЦАП.',
    },
    {
      id: 'PHYS11-TJB-II-Q6', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 6, type: 'single',
      topicKk: 'А бөлімі. Толқындық оптика', topicRu: 'Раздел А. Волновая оптика',
      promptKk: '6. Вакуумдегі жарық жылдамдығы c = 3·10⁸ м/с. Сыну көрсеткіші n = 1,2 болатын ортадағы жарықтың жылдамдығы қандай?',
      promptRu: '6. Скорость света в вакууме c = 3·10⁸ м/с. Какова скорость света в среде с показателем преломления n = 1,2?',
      optionsKk: ['3,6·10⁸ м/с', '2,5·10⁸ м/с', '1,5·10⁸ м/с', '2,0·10⁸ м/с'],
      optionsRu: ['3,6·10⁸ м/с', '2,5·10⁸ м/с', '1,5·10⁸ м/с', '2,0·10⁸ м/с'],
      correctAnswer: 1, points: 1, manualReview: false,
      explanationKk: 'v = 3·10⁸ / 1,2 = 2,5·10⁸ м/с (B).',
      explanationRu: 'v = 3·10⁸ / 1,2 = 2,5·10⁸ м/с (B).',
    },
    {
      id: 'PHYS11-TJB-II-Q7', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 7, type: 'single',
      topicKk: 'А бөлімі. Когеренттілік', topicRu: 'Раздел А. Когерентность',
      promptKk: '7. Жиіліктері бірдей және фазалар айырымы уақыт бойынша тұрақты толқындар қалай аталады?',
      promptRu: '7. Как называются волны с одинаковой частотой и постоянной во времени разностью фаз?',
      optionsKk: ['Когерентті', 'Тұрғын', 'Поляризацияланған', 'Модульденген'],
      optionsRu: ['Когерентные', 'Стоячие', 'Поляризованные', 'Модулированные'],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — Когерентті.',
      explanationRu: 'Правильный ответ: A — Когерентные.',
    },
    {
      id: 'PHYS11-TJB-II-Q8', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 8, type: 'single',
      topicKk: 'А бөлімі. Дисперсия', topicRu: 'Раздел А. Дисперсия',
      promptKk: '8. Ортаның сыну көрсеткішінің түскен жарықтың толқын ұзындығына (жиілігіне) тәуелділігі қандай құбылыс?',
      promptRu: '8. Зависимость показателя преломления среды от длины волны (частоты) света называется:',
      optionsKk: ['Интерференция', 'Дифракция', 'Дисперсия', 'Поляризация'],
      optionsRu: ['Интерференция', 'Дифракция', 'Дисперсия', 'Поляризация'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: C — Дисперсия.',
      explanationRu: 'Правильный ответ: C — Дисперсия.',
    },
    {
      id: 'PHYS11-TJB-II-Q9', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 9, type: 'single',
      topicKk: 'А бөлімі. Интерференция', topicRu: 'Раздел А. Интерференция',
      promptKk: '9. Екі когерентті толқынның жол айырымы Δd = (2k + 1)·(λ / 2) болғанда экранда не байқалады?',
      promptRu: '9. Что наблюдается при разности хода двух когерентных волн Δd = (2k + 1)·(λ / 2)?',
      optionsKk: ['Толық сөну (минимум)', 'Максимум', 'Толық ішкі шағылу', 'Дисперсия'],
      optionsRu: ['Полное гашение (минимум)', 'Максимум', 'Полное внутреннее отражение', 'Дисперсия'],
      correctAnswer: 0, points: 1, manualReview: false,
      explanationKk: 'Дұрыс жауап: A — Толық сөну (минимум).',
      explanationRu: 'Правильный ответ: A — Полное гашение (минимум).',
    },
    {
      id: 'PHYS11-TJB-II-Q10', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 10, type: 'single',
      topicKk: 'А бөлімі. Оптикалық байланыс', topicRu: 'Раздел А. Оптическая связь',
      promptKk: '10. Талшықты-оптикалық кабельдің ішкі өзегінің сыну көрсеткіші (n₁) сыртқы қабықшасының сыну көрсеткішіне (n₂) қарағанда қандай болуы тиіс?',
      promptRu: '10. Каким должен быть показатель преломления сердцевины оптоволокна (n₁) по сравнению с оболочкой (n₂)?',
      optionsKk: ['n₁ < n₂', 'n₁ = n₂', 'n₁ > n₂', 'n₁ = 0'],
      optionsRu: ['n₁ < n₂', 'n₁ = n₂', 'n₁ > n₂', 'n₁ = 0'],
      correctAnswer: 2, points: 1, manualReview: false,
      explanationKk: 'Толық ішкі шағылу шарты бойынша n₁ > n₂ (C).',
      explanationRu: 'По условию полного внутреннего отражения n₁ > n₂ (C).',
    },
    // --- В БӨЛІМІ. Құрылымдық есептер (5 x 4 = 20 балл) ---
    {
      id: 'PHYS11-TJB-II-Q11', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 11, type: 'open_explanation',
      topicKk: 'В бөлімі. 1-есеп (Қума толқын)', topicRu: 'Раздел В. Задача 1 (Бегущая волна)',
      promptKk: '1-есеп (4 балл). Серпімді ортада таралатын қума толқынның теңдеуі: y = 0,08·sin(2πt − 0,4πx) (м). Осы толқынның: 1) амплитудасын (A); 2) тербеліс периодын (T); 3) толқын ұзындығын (λ); 4) таралу жылдамдығын (v) толық шешу жолымен табыңыз.',
      promptRu: 'Задача 1 (4 балла). Уравнение бегущей волны: y = 0,08·sin(2πt − 0,4πx) (м). Найдите: 1) амплитуду (A); 2) период (T); 3) длину волны (λ); 4) скорость (v).',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: '1) A = 0,08 м; 2) ω = 2π = 2π/T ⇒ T = 1 с; 3) k = 0,4π = 2π/λ ⇒ λ = 5 м; 4) v = λ/T = 5 м/с.',
      explanationRu: '1) A = 0,08 м; 2) ω = 2π = 2π/T ⇒ T = 1 с; 3) k = 0,4π = 2π/λ ⇒ λ = 5 м; 4) v = λ/T = 5 м/с.',
      placeholderKk: 'Формулаларды, ХБЖ мәндерін және шешу жолын жазыңыз...', placeholderRu: 'Запишите формулы, единицы СИ и решение...',
    },
    {
      id: 'PHYS11-TJB-II-Q12', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 12, type: 'open_explanation',
      topicKk: 'В бөлімі. 2-есеп (Радиобайланыс)', topicRu: 'Раздел В. Задача 2 (Радиосвязь)',
      promptKk: '2-есеп (4 балл). Радиоқабылдағыштың тербелмелі контуры индуктивтілігі L = 0,4 мГн катушкадан және сыйымдылығы C = 160 пФ конденсатордан тұрады. Қабылдағыш қандай толқын ұзындығындағы (λ) радиостанцияны қабылдай алады? (c = 3·10⁸ м/с, π ≈ 3,14).',
      promptRu: 'Задача 2 (4 балла). Колебательный контур приёмника состоит из катушки L = 0,4 мГн и конденсатора C = 160 пФ. На какую длину волны (λ) настроен приёмник?',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'L = 4·10⁻⁴ Гн, C = 1,6·10⁻¹⁰ Ф; √(LC) ≈ 2,53·10⁻⁷ с; λ = 2πc·√(LC) ≈ 476,7 м.',
      explanationRu: 'L = 4·10⁻⁴ Гн, C = 1,6·10⁻¹⁰ Ф; √(LC) ≈ 2,53·10⁻⁷ с; λ = 2πc·√(LC) ≈ 476,7 м.',
      placeholderKk: 'ХБЖ-ға келтіріп, Томсон формуласымен есептеңіз...', placeholderRu: 'Переведите в СИ и вычислите по формуле Томсона...',
    },
    {
      id: 'PHYS11-TJB-II-Q13', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 13, type: 'open_explanation',
      topicKk: 'В бөлімі. 3-есеп (Интерференция)', topicRu: 'Раздел В. Задача 3 (Интерференция)',
      promptKk: '3-есеп (4 балл). Толқын ұзындығы λ = 500 нм монохроматты жарық екі когерентті көзден шығып, экранның M нүктесінде кездеседі. Егер екі сәуленің жол айырымы Δd = 2,0 мкм болса, M нүктесінде максимум әлде минимум байқалатынын есептеп дәлелдеңіз.',
      promptRu: 'Задача 3 (4 балла). Монохроматический свет λ = 500 нм сходится в точке M. При разности хода Δd = 2,0 мкм определите и докажите: максимум или минимум?',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'Δd / (λ/2) = 2,0 / 0,25 = 8 (жұп сан) немесе Δd = 4λ ⇒ M нүктесінде максимум байқалады.',
      explanationRu: 'Δd / (λ/2) = 2,0 / 0,25 = 8 (чётное) или Δd = 4λ ⇒ в точке M максимум.',
      placeholderKk: 'Жол айырымының қатынасын есептеп, қорытынды жасаңыз...', placeholderRu: 'Вычислите отношение разности хода и сделайте вывод...',
    },
    {
      id: 'PHYS11-TJB-II-Q14', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 14, type: 'open_explanation',
      topicKk: 'В бөлімі. 4-есеп (Дифракциялық тор)', topicRu: 'Раздел В. Задача 4 (Дифракционная решётка)',
      promptKk: '4-есеп (4 балл). Периоды d = 1·10⁻⁵ м дифракциялық торға толқын ұзындығы λ = 600 нм жарық нормаль бағытта түседі. Тордан экранға дейінгі қашықтық L = 1,5 м. Орталық максимумнан бірінші ретті (k = 1) максимумға дейінгі қашықтықты (h) табыңыз (sinφ ≈ h/L).',
      promptRu: 'Задача 4 (4 балла). На дифракционную решётку d = 1·10⁻⁵ м падает свет λ = 600 нм. Расстояние до экрана L = 1,5 м. Найдите h до 1-го максимума (k = 1).',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'h = kλL / d = (1 · 600·10⁻⁹ · 1,5) / (1·10⁻⁵) = 0,09 м = 9 см.',
      explanationRu: 'h = kλL / d = (1 · 600·10⁻⁹ · 1,5) / (1·10⁻⁵) = 0,09 м = 9 см.',
      placeholderKk: 'Дифракциялық тор формуласын жазып, h мәнін табыңыз...', placeholderRu: 'Запишите формулу решётки и найдите h...',
    },
    {
      id: 'PHYS11-TJB-II-Q15', subjectId: 'physics', grade: '11', assessmentType: 'TJB', variant: 'II', order: 15, type: 'open_explanation',
      topicKk: 'В бөлімі. 5-есеп (Малюс заңы)', topicRu: 'Раздел В. Задача 5 (Закон Малюса)',
      promptKk: '5-есеп (4 балл). Поляризатордан өткен жарықтың интенсивтілігі I₀ = 80 Вт/м². Поляризатор мен анализатордың өткізу жазықтықтарының арасындағы бұрыш α = 30° болса, анализатордан шыққан жарықтың интенсивтілігін (I) табыңыз (cos²30° = 0,75).',
      promptRu: 'Задача 5 (4 балла). Интенсивность света после поляризатора I₀ = 80 Вт/м². Угол α = 30°. Найдите интенсивность (I) после анализатора (cos²30° = 0,75).',
      correctAnswer: '', points: 4, manualReview: true,
      explanationKk: 'I = I₀·cos²30° = 80 · 0,75 = 60 Вт/м².',
      explanationRu: 'I = I₀·cos²30° = 80 · 0,75 = 60 Вт/м².',
      placeholderKk: 'Малюс заңы формуласымен есептеңіз...', placeholderRu: 'Вычислите по закону Малюса...',
    },
  ];
}

function getDefaultPhysics11BjbQuestions_() {
  return getDefaultPhysics11TjbVariant1Questions_().map(function (q) {
    return mergeObjects_(q, {
      id: q.id.replace('PHYS11-TJB-I-', 'PHYS11-BJB-I-'),
      assessmentType: 'BJB',
      variant: 'I',
    });
  });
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
    return sheet;
  }
  // Auto-migrate any newly added columns to existing sheets
  const lastCol = sheet.getLastColumn();
  const existingHeaders = lastCol > 0
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String)
    : [];
  const missing = headers.filter(function (h) { return existingHeaders.indexOf(h) === -1; });
  if (missing.length > 0) {
    const startCol = existingHeaders.length + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold');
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
  const g5 = Number(s.grade5Min || 87);
  const g4 = Number(s.grade4Min || 67);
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

function buildStudentKey_(fullName, className, assessmentType, subjectId) {
  const norm = function (s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[«»"'`()]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  };
  return norm(fullName) + '|' + norm(className) + '|' + String(subjectId || 'informatics') + '|' + assessmentType;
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
