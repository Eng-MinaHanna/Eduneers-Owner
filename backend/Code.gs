/**
 * Eduneers System — Backend آمن (Google Apps Script Web App)
 * ============================================================
 * السكربت ده مربوط بشيت سجل خاص (Registry) في حساب المالك.
 * انشره Web App بالإعدادات: Execute as: Me — Who has access: Anyone.
 *
 * ليه آمن رغم Anyone؟ لأن تسجيل الدخول لازم يبعت Google ID token، والسيرفر
 * بيتحقق منه فعلياً عند جوجل (tokeninfo) وبيتأكد إن aud هو الـClient ID
 * بتاعنا وإن الإيميل موثّق والتوكن مش منتهي. بعدها السيرفر بيصدر توكن
 * جلسة خاص بالمنظومة (بيتخزن الـhash بتاعه بس في تاب Sessions) فالمستخدم
 * يفضل مسجل لحد ما يعمل تسجيل خروج بنفسه أو حسابه يتوقف. الدور والصلاحيات
 * بيتجابوا من شيت السجل مع كل طلب، والإيميل اللي الواجهة تبعته مش إثبات
 * هوية ومش بنثق فيه أبداً.
 */

// نفس OAuth Client ID بتاع Eduneers Tools (معرّف عام، مش سر).
var CLIENT_ID = '1063537921701-5amqoj2gj4vp0ospec6i8fnm82ln9snu.apps.googleusercontent.com';

var ROLES = ['Owner', 'CO-Founder', 'Team Manager', 'Cadre Manager', 'Coordinator', 'Cadre'];
var ADMIN_ROLES = ['Owner', 'CO-Founder', 'Team Manager', 'Cadre Manager'];
// اللي يضيف ويعدّل ويوقف: المالك والكوفاوندر والتيم مانجر بس.
// الـCadre Manager متابعة بس: يشوف القوائم وميلمسش حاجة.
var WRITE_ROLES = ['Owner', 'CO-Founder', 'Team Manager'];
var GROUP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

var USERS_HEADERS = ['email', 'name', 'role', 'group', 'status', 'addedBy', 'createdAt', 'updatedAt'];
var GROUPS_HEADERS = ['letter', 'sheetUrl', 'sheetId', 'status', 'updatedBy', 'updatedAt', 'syncUrl', 'round', 'onlineTasks'];
var STUDENT_FILES_HEADERS = ['code', 'group', 'fileId', 'fileUrl', 'updatedBy', 'updatedAt'];
var DEFAULT_ROUND = '11'; // الراوند الحالية، المالك يقدر يغيرها لكل جروب من الداشبورد
var AUDIT_HEADERS = ['timestamp', 'actorEmail', 'action', 'target', 'details'];
var SESSIONS_HEADERS = ['tokenHash', 'email', 'createdAt', 'status'];

/* ===================== الإعداد الأول ===================== */

/**
 * شغّلها مرة واحدة من محرر Apps Script بعد لصق الكود.
 * بتنشئ التابات، تزرع الجروبات A-Z، وتضيف منفّذ السكربت كـOwner.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, 'Users', USERS_HEADERS);
  ensureSheet_(ss, 'Groups', GROUPS_HEADERS);
  ensureSheet_(ss, 'Audit', AUDIT_HEADERS);
  ensureSheet_(ss, 'Sessions', SESSIONS_HEADERS);
  ensureSheet_(ss, 'StudentFiles', STUDENT_FILES_HEADERS);
  ensureSheet_(ss, 'Settings', ['key', 'value', 'updatedBy', 'updatedAt']);
  ensureSheet_(ss, 'Notifications', ['id', 'email', 'message', 'createdAt', 'read']);
  ensureSheet_(ss, 'Announcements', ['id', 'message', 'createdBy', 'createdAt', 'status']);
  applyDropdowns_(ss);

  var groups = readRows_('Groups');
  var existing = {};
  groups.forEach(function (g) { existing[g.letter] = true; });
  GROUP_LETTERS.forEach(function (letter) {
    if (!existing[letter]) {
      appendRow_('Groups', [letter, '', '', 'empty', '', '', '', DEFAULT_ROUND]);
    }
  });

  var myEmail = (Session.getActiveUser().getEmail() || '').toLowerCase();
  if (myEmail) {
    var users = readRows_('Users');
    var found = users.some(function (u) { return u.email === myEmail; });
    if (!found) {
      var now = new Date().toISOString();
      appendRow_('Users', [myEmail, 'المالك', 'Owner', '', 'active', 'setup', now, now]);
    }
    audit_(myEmail, 'setup', myEmail, 'تهيئة السجل وإضافة المالك');
  }
  return 'تم الإعداد ✅ الجروبات A-Z جاهزة، و' + (myEmail || 'منفّذ السكربت') + ' هو الـOwner.';
}

/**
 * قوائم اختيار (dropdown) للحقول الثابتة، عشان الإدخال اليدوي في الشيت
 * ما يبوّظش القيم: الدور والجروب والحالة في Users، والحرف والحالة في Groups.
 */
function applyDropdowns_(ss) {
  var users = ss.getSheetByName('Users');
  setDropdown_(users, 3, ROLES);                       // role
  setDropdown_(users, 4, GROUP_LETTERS);               // group (فاضي مسموح للإدارة)
  setDropdown_(users, 5, ['active', 'disabled']);      // status

  var groups = ss.getSheetByName('Groups');
  setDropdown_(groups, 1, GROUP_LETTERS);              // letter
  setDropdown_(groups, 4, ['empty', 'active']);        // status
}

function setDropdown_(sheet, column, values) {
  if (!sheet) return;
  var rows = Math.max(sheet.getMaxRows(), 200);
  if (sheet.getMaxRows() < rows) sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(values, true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, column, rows - 1, 1).setDataValidation(rule);
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  var values = sheet.getDataRange().getValues();
  if (!values.length || !values[0].join('')) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    // أعمدة اتضافت في نسخة أحدث (زي syncUrl) تتزود في آخر الهيدر من غير ما نمس البيانات.
    var existing = values[0].map(function (h) { return String(h); });
    headers.forEach(function (h) {
      if (existing.indexOf(h) === -1) {
        existing.push(h);
        sheet.getRange(1, existing.length).setValue(h);
      }
    });
  }
  return sheet;
}

/* ===================== نقطة الدخول ===================== */

function doGet() {
  // فحص حياة بس، من غير أي بيانات.
  return json_({ ok: true, service: 'eduneers-backend' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = {};
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (err) { return json_({ ok: false, error: 'bad_request', message: 'طلب غير صالح.' }); }

    var action = String(body.action || '');
    // login لازم Google ID token فعلي. باقي الطلبات تقبل توكن الجلسة
    // (يفضل مسجل لحد تسجيل الخروج) أو ID token كبديل متوافق.
    var identity = null;
    if (action !== 'login' && body.sessionToken) {
      identity = verifySession_(body.sessionToken);
    }
    if (!identity && body.idToken) {
      identity = verifyIdToken_(body.idToken);
    }
    if (!identity && body.accessToken) {
      identity = verifyAccessToken_(body.accessToken);
    }
    if (!identity) {
      return json_({ ok: false, error: 'unauthorized', message: 'تسجيل الدخول غير صالح أو انتهى. سجّل دخول من جديد.' });
    }

    var actor = findUser_(identity.email);
    if (!actor) {
      return json_({ ok: false, error: 'not_registered', message: 'إيميلك مش مسجل في المنظومة. كلّم المالك يضيفك من الداشبورد.' });
    }
    if (actor.status !== 'active') {
      return json_({ ok: false, error: 'disabled', message: 'حسابك موقوف حالياً. كلّم الإدارة.' });
    }

    var writeActions = ['login', 'logout', 'addUser', 'updateUser', 'setGroupSheet', 'setGroupRound', 'setStudentFile', 'deleteStudentFile',
      'setOnlineTasks', 'setCancelledTasks', 'markAttendance', 'bulkSet', 'bulkSetValues',
      'postAnnouncement', 'markNotificationsRead',
      'dashRepSave', 'dashRepDelete', 'dashAddUniversity', 'dashUniversitySave', 'dashSetLink',
      'dashTeamSave', 'dashTeamDelete'];
    if (writeActions.indexOf(action) !== -1) lock.waitLock(20000);

    var result;
    switch (action) {
      case 'login': result = actionLogin_(actor); break;
      case 'logout': result = actionLogout_(actor, body); break;
      case 'me': result = actionMe_(actor); break;
      case 'myGroup': result = actionMyGroup_(actor); break;
      case 'listUsers': result = actionListUsers_(actor); break;
      case 'listGroups': result = actionListGroups_(actor); break;
      case 'addUser': result = actionAddUser_(actor, body); break;
      case 'updateUser': result = actionUpdateUser_(actor, body); break;
      case 'setGroupSheet': result = actionSetGroupSheet_(actor, body); break;
      case 'setGroupRound': result = actionSetGroupRound_(actor, body); break;
      case 'setOnlineTasks': result = actionSetOnlineTasks_(actor, body); break;
      case 'setCancelledTasks': result = actionSetCancelledTasks_(actor, body); break;
      case 'listAudit': result = actionListAudit_(actor); break;
      case 'listNotifications': result = actionListNotifications_(actor); break;
      case 'markNotificationsRead': result = actionMarkNotificationsRead_(actor); break;
      case 'markAttendance': result = actionMarkAttendance_(actor, body); break;
      case 'attendanceStats': result = actionAttendanceStats_(actor, body); break;
      case 'groupGrades': result = actionGroupGrades_(actor, body); break;
      case 'bulkSet': result = actionBulkSet_(actor, body); break;
      case 'bulkSetValues': result = actionBulkSetValues_(actor, body); break;
      case 'postAnnouncement': result = actionPostAnnouncement_(actor, body); break;
      case 'listAnnouncements': result = actionListAnnouncements_(); break;
      case 'listStudentFiles': result = actionListStudentFiles_(actor, body); break;
      case 'setStudentFile': result = actionSetStudentFile_(actor, body); break;
      case 'deleteStudentFile': result = actionDeleteStudentFile_(actor, body); break;
      case 'dashReps': result = actionDashReps_(actor); break;
      case 'dashRepSave': result = actionDashRepSave_(actor, body); break;
      case 'dashRepDelete': result = actionDashRepDelete_(actor, body); break;
      case 'dashAddUniversity': result = actionDashAddUniversity_(actor, body); break;
      case 'dashUniversitySave': result = actionDashUniversitySave_(actor, body); break;
      case 'dashSetLink': result = actionDashSetLink_(actor, body); break;
      case 'dashTeam': result = actionDashTeam_(actor); break;
      case 'dashTeamPhoto': result = actionDashTeamPhoto_(actor, body); break;
      case 'dashTeamSave': result = actionDashTeamSave_(actor, body); break;
      case 'dashTeamDelete': result = actionDashTeamDelete_(actor, body); break;
      default: result = { ok: false, error: 'unknown_action', message: 'إجراء غير معروف.' };
    }
    return json_(result);
  } catch (err) {
    return json_({ ok: false, error: 'server_error', message: 'حصل خطأ في السيرفر. حاول تاني.' });
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

/* ===================== التحقق من الهوية ===================== */

/**
 * يتحقق من Google ID token عند جوجل نفسها.
 * يرجع {email, name} أو null. لا يثق في أي إيميل مرسل من الواجهة.
 */
function verifyIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string') return null;
  var res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) return null;
  var info;
  try { info = JSON.parse(res.getContentText()); } catch (err) { return null; }

  if (info.aud !== CLIENT_ID) return null;
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') return null;
  if (info.email_verified !== true && info.email_verified !== 'true') return null;
  if (!info.email) return null;
  var exp = Number(info.exp || 0);
  if (!exp || exp * 1000 <= Date.now()) return null;

  return { email: String(info.email).toLowerCase(), name: info.name || '' };
}


/** يتحقق من OAuth access token عند جوجل ويرجع {email,name} أو null. */
function verifyAccessToken_(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return null;
  var res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(accessToken),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  var info; try { info = JSON.parse(res.getContentText()); } catch (err) { return null; }
  var aud = info.aud || info.azp || info.issued_to;
  if (aud !== CLIENT_ID) return null;
  if (!info.expires_in || Number(info.expires_in) <= 0) return null;
  var ui = UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo',
    { headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true });
  if (ui.getResponseCode() !== 200) return null;
  var u; try { u = JSON.parse(ui.getContentText()); } catch (err) { return null; }
  if (!u.email || (u.email_verified !== true && u.email_verified !== 'true')) return null;
  return { email: String(u.email).toLowerCase(), name: u.name || '' };
}

/* ===================== جلسات تسجيل الدخول ===================== */
// توكن الجلسة عشوائي وبيتخزن الـSHA-256 hash بتاعه بس، فتسريب شيت السجل
// ما يديش حد توكن صالح. الجلسة ما بتنتهيش بوقت: بتفضل شغالة لحد تسجيل
// الخروج (revoke) أو إيقاف الحساب (بيترفض مع كل طلب).

function ensureSessionsSheet_() {
  // إنشاء كسول عشان تحديث الكود يشتغل من غير إعادة تشغيل setup.
  return ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'Sessions', SESSIONS_HEADERS);
}

function hashToken_(token) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(token), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var hex = ((b + 256) % 256).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

function createSession_(email) {
  ensureSessionsSheet_();
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  appendRow_('Sessions', [hashToken_(token), email, new Date().toISOString(), 'active']);
  return token;
}

function findSession_(token) {
  if (!token || typeof token !== 'string') return null;
  ensureSessionsSheet_();
  var hash = hashToken_(token);
  var sessions = readRows_('Sessions');
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].tokenHash === hash) return sessions[i];
  }
  return null;
}

function verifySession_(token) {
  var session = findSession_(token);
  if (!session || session.status !== 'active') return null;
  return { email: session.email, name: '' };
}

function actionLogin_(actor) {
  var sessionToken = createSession_(actor.email);
  audit_(actor.email, 'login', actor.email, 'تسجيل دخول وإصدار جلسة');
  var result = actionMe_(actor);
  result.sessionToken = sessionToken;
  return result;
}

function actionLogout_(actor, body) {
  var session = findSession_(body.sessionToken);
  if (session && session.email === actor.email && session.status === 'active') {
    writeRow_('Sessions', session._row,
      [session.tokenHash, session.email, session.createdAt, 'revoked']);
    audit_(actor.email, 'logout', actor.email, 'تسجيل خروج وإلغاء الجلسة');
  }
  return { ok: true };
}

/* ===================== الصلاحيات ===================== */

function isAdmin_(user) { return ADMIN_ROLES.indexOf(user.role) !== -1; }
function canWrite_(user) { return WRITE_ROLES.indexOf(user.role) !== -1; }
function isOwner_(user) { return user.role === 'Owner'; }
function isHighRole_(role) { return role === 'Owner' || role === 'CO-Founder'; }

function deny_(message) { return { ok: false, error: 'forbidden', message: message }; }

/* ===================== الإجراءات ===================== */

function publicUser_(u) {
  return {
    email: u.email, name: u.name, role: u.role, group: u.group,
    status: u.status, addedBy: u.addedBy, createdAt: u.createdAt, updatedAt: u.updatedAt
  };
}

function publicGroup_(g) {
  return {
    letter: g.letter, name: 'Group ' + g.letter,
    sheetUrl: g.sheetUrl, sheetId: g.sheetId, status: g.status,
    syncUrl: g.syncUrl || '', round: g.round || DEFAULT_ROUND,
    onlineTasks: parseOnlineTasks_(g.onlineTasks),
    updatedBy: g.updatedBy, updatedAt: g.updatedAt
  };
}

function findGroup_(letter) {
  if (!letter) return null;
  var groups = readRows_('Groups');
  for (var i = 0; i < groups.length; i++) {
    if (groups[i].letter === letter) return groups[i];
  }
  return null;
}

function actionMe_(actor) {
  var group = findGroup_(actor.group);
  return {
    ok: true,
    user: publicUser_(actor),
    isAdmin: isAdmin_(actor),
    canWrite: canWrite_(actor),
    group: group ? publicGroup_(group) : null,
    onlineTasks: globalOnlineTasks_(),
    cancelledTasks: globalCancelledTasks_()
  };
}

function actionMyGroup_(actor) {
  if (!actor.group) {
    return { ok: true, group: null, message: 'مش مسند ليك جروب لسه.' };
  }
  var group = findGroup_(actor.group);
  return { ok: true, group: group ? publicGroup_(group) : null };
}

function actionListUsers_(actor) {
  if (!isAdmin_(actor)) return deny_('قائمة المستخدمين للإدارة بس.');
  return { ok: true, users: readRows_('Users').map(publicUser_) };
}

function actionListGroups_(actor) {
  if (!isAdmin_(actor)) return deny_('قائمة الجروبات للإدارة بس.');
  var groups = readRows_('Groups').map(publicGroup_);
  groups.sort(function (a, b) { return a.letter < b.letter ? -1 : 1; });
  return { ok: true, groups: groups };
}

function validEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '');
}

function validGroup_(group, role) {
  if (group === '' || group == null) {
    // الجروب اختياري لأدوار الإدارة، وإلزامي للكوردينيتور والكادر.
    return role !== 'Coordinator' && role !== 'Cadre';
  }
  return GROUP_LETTERS.indexOf(group) !== -1;
}

function actionAddUser_(actor, body) {
  if (!canWrite_(actor)) return deny_('إضافة المستخدمين للمالك والكوفاوندر والتيم مانجر بس. الـCadre Manager متابعة بس.');

  var email = String(body.email || '').trim().toLowerCase();
  var name = String(body.name || '').trim();
  var role = String(body.role || '');
  var group = String(body.group || '').trim().toUpperCase();

  if (!validEmail_(email)) return { ok: false, error: 'invalid', message: 'إيميل غير صالح.' };
  if (!name) return { ok: false, error: 'invalid', message: 'الاسم مطلوب.' };
  if (ROLES.indexOf(role) === -1) return { ok: false, error: 'invalid', message: 'دور غير معروف.' };
  if (!validGroup_(group, role)) {
    return { ok: false, error: 'invalid', message: 'اختار جروب من A لحد Z (إلزامي للكوردينيتور والكادر).' };
  }
  if (isHighRole_(role) && !isOwner_(actor)) {
    return deny_('المالك بس يقدر يمنح Owner أو CO-Founder.');
  }
  if (findUser_(email)) {
    return { ok: false, error: 'duplicate', message: 'المستخدم ده مسجل أصلاً.' };
  }

  var now = new Date().toISOString();
  appendRow_('Users', [email, name, role, group, 'active', actor.email, now, now]);
  audit_(actor.email, 'addUser', email, role + (group ? ' / Group ' + group : ''));
  return { ok: true, user: publicUser_(findUser_(email)) };
}

function actionUpdateUser_(actor, body) {
  if (!canWrite_(actor)) return deny_('تعديل المستخدمين للمالك والكوفاوندر والتيم مانجر بس. الـCadre Manager متابعة بس.');

  var email = String(body.email || '').trim().toLowerCase();
  var target = findUser_(email);
  if (!target) return { ok: false, error: 'not_found', message: 'المستخدم مش موجود.' };

  var name = body.name != null ? String(body.name).trim() : target.name;
  var role = body.role != null ? String(body.role) : target.role;
  var group = body.group != null ? String(body.group).trim().toUpperCase() : target.group;
  var status = body.status != null ? String(body.status) : target.status;

  if (!name) return { ok: false, error: 'invalid', message: 'الاسم مطلوب.' };
  if (ROLES.indexOf(role) === -1) return { ok: false, error: 'invalid', message: 'دور غير معروف.' };
  if (status !== 'active' && status !== 'disabled') {
    return { ok: false, error: 'invalid', message: 'حالة غير معروفة.' };
  }
  if (!validGroup_(group, role)) {
    return { ok: false, error: 'invalid', message: 'اختار جروب من A لحد Z (إلزامي للكوردينيتور والكادر).' };
  }

  // محدش يعدّل دوره أو حالته بنفسه (منع ترقية النفس أو قفل الحساب).
  if (actor.email === email && (role !== target.role || status !== target.status)) {
    return deny_('مش تقدر تغيّر دورك أو حالتك بنفسك.');
  }
  // الأدوار العليا: المالك بس يعدّلها أو يمنحها.
  if (!isOwner_(actor) && (isHighRole_(target.role) || isHighRole_(role))) {
    return deny_('المالك بس يقدر يعدّل أو يمنح Owner وCO-Founder.');
  }
  // حماية آخر Owner نشط.
  if (target.role === 'Owner' && (role !== 'Owner' || status !== 'active')) {
    var activeOwners = readRows_('Users').filter(function (u) {
      return u.role === 'Owner' && u.status === 'active';
    }).length;
    if (activeOwners <= 1) return deny_('ده آخر Owner نشط، مش ينفع تنزّل دوره أو توقفه.');
  }

  var now = new Date().toISOString();
  writeRow_('Users', target._row, [email, name, role, group, status, target.addedBy, target.createdAt, now]);
  audit_(actor.email, 'updateUser', email,
    target.role + '/' + (target.group || '-') + '/' + target.status +
    ' ← ' + role + '/' + (group || '-') + '/' + status);
  return { ok: true, user: publicUser_(findUser_(email)) };
}

function extractSheetId_(url) {
  var text = String(url || '').trim();
  if (!text) return '';
  var match = text.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);
  if (match) return match[1];
  if (/^[A-Za-z0-9_-]{20,}$/.test(text)) return text; // معرّف خام
  return null;
}

function actionSetGroupSheet_(actor, body) {
  var letter = String(body.letter || '').trim().toUpperCase();
  if (GROUP_LETTERS.indexOf(letter) === -1) {
    return { ok: false, error: 'invalid', message: 'جروب غير معروف.' };
  }
  // أصحاب صلاحية التعديل لأي جروب، والكوردينيتور لجروبه هو بس، والباقي ممنوع (منهم Cadre Manager: متابعة بس).
  var allowed = canWrite_(actor) ||
    (actor.role === 'Coordinator' && actor.group === letter);
  if (!allowed) return deny_('مش مسموح تعدّل رابط شيت الجروب ده.');

  var sheetUrl = String(body.sheetUrl || '').trim();
  var sheetId = extractSheetId_(sheetUrl);
  if (sheetUrl && sheetId === null) {
    return { ok: false, error: 'invalid', message: 'رابط الشيت مش مفهوم. الصق رابط Google Sheets كامل.' };
  }
  if (!sheetUrl) sheetId = '';

  var group = findGroup_(letter);
  if (!group) return { ok: false, error: 'not_found', message: 'الجروب مش موجود في السجل. شغّل setup.' };
  // رابط المزامنة الفورية اختياري: لو ما اتبعتش يفضل زي ما هو.
  var syncUrl = body.syncUrl != null ? String(body.syncUrl).trim() : (group.syncUrl || '');
  if (syncUrl && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(syncUrl)) {
    return { ok: false, error: 'invalid', message: 'رابط المزامنة مش شكله رابط Web App. لازم ينتهي بـ /exec.' };
  }

  var now = new Date().toISOString();
  var status = sheetUrl ? 'active' : 'empty';
  writeRow_('Groups', group._row, [letter, sheetUrl, sheetId, status, actor.email, now, syncUrl, group.round || DEFAULT_ROUND, group.onlineTasks || '']);
  audit_(actor.email, 'setGroupSheet', 'Group ' + letter, sheetUrl || '(تم مسح الرابط)');
  return { ok: true, group: publicGroup_(findGroup_(letter)) };
}

/* ===================== الراوند وملفات الطلاب الفردية ===================== */
// الكوردينيتور يدخل رقم الطالب بس، والكود يتكون: حرف الجروب + الرقم + EDUR + الراوند.
// مثال: كوردينيتور Group A يكتب 1 فيبقى الكود A1EDUR11.

function actionSetGroupRound_(actor, body) {
  if (!isOwner_(actor)) return deny_('تحديد الراوند للمالك بس.');
  var letter = String(body.letter || '').trim().toUpperCase();
  var round = String(body.round == null ? '' : body.round).trim();
  if (GROUP_LETTERS.indexOf(letter) === -1) {
    return { ok: false, error: 'invalid', message: 'جروب غير معروف.' };
  }
  if (!/^\d{1,3}$/.test(round)) {
    return { ok: false, error: 'invalid', message: 'الراوند رقم، مثال 11.' };
  }
  var group = findGroup_(letter);
  if (!group) return { ok: false, error: 'not_found', message: 'الجروب مش موجود في السجل. شغّل setup.' };
  writeRow_('Groups', group._row,
    [letter, group.sheetUrl, group.sheetId, group.status, actor.email,
     new Date().toISOString(), group.syncUrl || '', round, group.onlineTasks || '']);
  audit_(actor.email, 'setGroupRound', 'Group ' + letter, 'EDUR' + round);
  return { ok: true, group: publicGroup_(findGroup_(letter)) };
}

function parseOnlineTasks_(value) {
  try {
    var arr = JSON.parse(value || '[]');
    return Array.isArray(arr) ? arr.filter(function (n) { return n >= 1 && n <= 17; }) : [];
  } catch (e) { return []; }
}

/* المحاضرات الأونلاين: تحديد عام لكل الجروبات، المالك أو التيم مانجر بس،
   ودرجة حضورها ما بتتحسبش ومحدش يدخل درجات فيها وهي أونلاين. */
function globalSettingTasks_(key) {
  try {
    var rows = readRows_('Settings');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].key === key) return parseOnlineTasks_(rows[i].value);
    }
  } catch (e) { /* تاب الإعدادات لسه ما اتعملش، شغّل setup */ }
  return [];
}
function globalOnlineTasks_() { return globalSettingTasks_('onlineTasks'); }
function globalCancelledTasks_() { return globalSettingTasks_('cancelledTasks'); }

function saveSettingTasks_(actor, key, tasks, auditAction) {
  var clean = [];
  (Array.isArray(tasks) ? tasks : []).forEach(function (n) {
    n = Number(n);
    if (n >= 1 && n <= 17 && clean.indexOf(n) === -1) clean.push(n);
  });
  clean.sort(function (a, b) { return a - b; });
  var sheet = ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'Settings',
    ['key', 'value', 'updatedBy', 'updatedAt']);
  var rows = readRows_('Settings');
  var found = null;
  rows.forEach(function (r) { if (r.key === key) found = r; });
  var values = [key, JSON.stringify(clean), actor.email, new Date().toISOString()];
  if (found) writeRow_('Settings', found._row, values);
  else sheet.appendRow(values);
  audit_(actor.email, auditAction, 'كل الجروبات', clean.join(','));
  return clean;
}

function actionSetOnlineTasks_(actor, body) {
  if (!isOwner_(actor) && actor.role !== 'Team Manager') {
    return deny_('تحديد المحاضرات الأونلاين للمالك والتيم مانجر بس.');
  }
  var clean = saveSettingTasks_(actor, 'onlineTasks', body.onlineTasks, 'setOnlineTasks');
  notifyCoordinators_('🌐 المحاضرات الأونلاين دلوقتي: ' +
    (clean.length ? clean.map(function (t) { return 'Task ' + t; }).join('، ') : 'مفيش'));
  return { ok: true, onlineTasks: clean, cancelledTasks: globalCancelledTasks_() };
}

/* إلغاء تاسك: لو مفيش تاسك أصلاً، المالك أو التيم مانجر يلغيه على كل الجروبات،
   فيتقفل إدخاله ويتشال من كل الحسابات، ويرجع بزر عدم الإلغاء. */
function actionSetCancelledTasks_(actor, body) {
  if (!isOwner_(actor) && actor.role !== 'Team Manager') {
    return deny_('إلغاء التاسكات للمالك والتيم مانجر بس.');
  }
  var clean = saveSettingTasks_(actor, 'cancelledTasks', body.cancelledTasks, 'setCancelledTasks');
  notifyCoordinators_('🚫 التاسكات الملغية دلوقتي: ' +
    (clean.length ? clean.map(function (t) { return 'Task ' + t; }).join('، ') : 'مفيش'));
  return { ok: true, cancelledTasks: clean, onlineTasks: globalOnlineTasks_() };
}

function studentFilesGroup_(actor, body) {
  // الإدارة لأي جروب، والكوردينيتور لجروبه هو بس.
  var letter = String(body.letter || actor.group || '').trim().toUpperCase();
  if (GROUP_LETTERS.indexOf(letter) === -1) return null;
  if (isAdmin_(actor)) return letter;
  if (actor.role === 'Coordinator' && actor.group === letter) return letter;
  return null;
}

function ensureStudentFilesSheet_() {
  return ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'StudentFiles', STUDENT_FILES_HEADERS);
}

function actionListStudentFiles_(actor, body) {
  var letter = studentFilesGroup_(actor, body);
  if (!letter) return deny_('مش مسموح تشوف ملفات الجروب ده.');
  ensureStudentFilesSheet_();
  var files = readRows_('StudentFiles')
    .filter(function (f) { return f.group === letter; })
    .map(function (f) {
      return { code: f.code, group: f.group, fileId: f.fileId, fileUrl: f.fileUrl };
    });
  files.sort(function (a, b) {
    return parseInt(a.code.replace(/[^0-9]/g, ''), 10) - parseInt(b.code.replace(/[^0-9]/g, ''), 10);
  });
  return { ok: true, letter: letter, files: files };
}

function actionSetStudentFile_(actor, body) {
  var letter = studentFilesGroup_(actor, body);
  if (!letter) return deny_('مش مسموح تعدّل ملفات الجروب ده.');
  if (!canWrite_(actor) && actor.role !== 'Coordinator') {
    return deny_('الـCadre Manager متابعة بس.');
  }
  var number = String(body.number == null ? '' : body.number).trim();
  if (!/^\d{1,3}$/.test(number) || Number(number) < 1) {
    return { ok: false, error: 'invalid', message: 'اكتب رقم الطالب بس، مثال 1 أو 20.' };
  }
  var fileUrl = String(body.fileUrl || '').trim();
  var fileId = extractSheetId_(fileUrl);
  if (!fileUrl || fileId === null) {
    return { ok: false, error: 'invalid', message: 'الصق رابط ملف الطالب الفردي كامل.' };
  }
  var group = findGroup_(letter);
  var round = (group && group.round) || DEFAULT_ROUND;
  var code = letter + Number(number) + 'EDUR' + round;
  ensureStudentFilesSheet_();
  var existing = readRows_('StudentFiles').filter(function (f) { return f.code === code; })[0];
  var now = new Date().toISOString();
  if (existing) {
    writeRow_('StudentFiles', existing._row, [code, letter, fileId, fileUrl, actor.email, now]);
  } else {
    appendRow_('StudentFiles', [code, letter, fileId, fileUrl, actor.email, now]);
  }
  audit_(actor.email, 'setStudentFile', code, fileUrl);
  return { ok: true, file: { code: code, group: letter, fileId: fileId, fileUrl: fileUrl } };
}

function actionDeleteStudentFile_(actor, body) {
  var letter = studentFilesGroup_(actor, body);
  if (!letter) return deny_('مش مسموح تعدّل ملفات الجروب ده.');
  if (!canWrite_(actor) && actor.role !== 'Coordinator') {
    return deny_('الـCadre Manager متابعة بس.');
  }
  var code = String(body.code || '').trim().toUpperCase();
  ensureStudentFilesSheet_();
  var existing = readRows_('StudentFiles')
    .filter(function (f) { return f.code === code && f.group === letter; })[0];
  if (!existing) return { ok: false, error: 'not_found', message: 'الملف ده مش مسجل.' };
  sheet_('StudentFiles').deleteRow(existing._row);
  audit_(actor.email, 'deleteStudentFile', code, '');
  return { ok: true, code: code };
}

/* ===================== قراءة/كتابة السجل ===================== */

function sheet_(name) {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
}

function readRows_(name) {
  var values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0];
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    if (!values[r].join('')) continue;
    var obj = { _row: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      obj[headers[c]] = values[r][c] == null ? '' : String(values[r][c]);
    }
    rows.push(obj);
  }
  return rows;
}

function findUser_(email) {
  var users = readRows_('Users');
  for (var i = 0; i < users.length; i++) {
    if (users[i].email === email) return users[i];
  }
  return null;
}

function appendRow_(name, row) {
  sheet_(name).appendRow(row);
}

function writeRow_(name, rowNumber, row) {
  sheet_(name).getRange(rowNumber, 1, 1, row.length).setValues([row]);
}

/* ===================== إشعارات وسجل تعديلات وحضور الكادرز ===================== */
function notifyCoordinators_(message) {
  try {
    var sheet = ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'Notifications',
      ['id', 'email', 'message', 'createdAt', 'read']);
    var users = readRows_('Users').filter(function (u) {
      return u.status === 'active' && (u.role === 'Coordinator' || u.role === 'Cadre');
    });
    users.forEach(function (u) {
      sheet.appendRow([Utilities.getUuid(), u.email, message, new Date().toISOString(), '']);
    });
  } catch (e) { /* الإشعار ما يوقفش العملية الأصلية */ }
}

function actionListNotifications_(actor) {
  var rows = [];
  try { rows = readRows_('Notifications'); } catch (e) { rows = []; }
  var mine = rows.filter(function (r) { return r.email === actor.email && !r.read; })
    .map(function (r) { return { id: r.id, message: r.message, createdAt: r.createdAt }; });
  return { ok: true, notifications: mine };
}

function actionMarkNotificationsRead_(actor) {
  var rows = [];
  try { rows = readRows_('Notifications'); } catch (e) { return { ok: true }; }
  rows.forEach(function (r) {
    if (r.email === actor.email && !r.read) {
      writeRow_('Notifications', r._row, [r.id, r.email, r.message, r.createdAt, 'yes']);
    }
  });
  return { ok: true };
}

function actionListAudit_(actor) {
  if (!isOwner_(actor)) return deny_('سجل التعديلات للمالك بس.');
  var rows = readRows_('Audit').slice(-200).reverse().map(function (r) {
    return { timestamp: r.timestamp, actorEmail: r.actorEmail, action: r.action,
             target: r.target, details: r.details };
  });
  return { ok: true, audit: rows };
}

var ATTENDANCE_TASK_COLS = {1:'G',2:'H',3:'J',4:'K',5:'M',6:'N',7:'P',8:'Q',9:'R',10:'S',
  11:'V',12:'W',13:'Y',14:'Z',15:'AC',16:'AD',17:'AE'};

var BULK_COMPONENTS = { main: 0, attendance: 1, feedback: 2, attitude: 3, quiz: 4, bonus: 5 };
function actionBulkSet_(actor, body) {
  if (!canWrite_(actor) && actor.role !== 'Coordinator') {
    return deny_('الأدوات الجماعية للكوردينيتور والإدارة بس.');
  }
  var letter = actor.role === 'Coordinator'
    ? String(actor.group || '').toUpperCase()
    : String(body.group || body.letter || '').toUpperCase();
  var task = Number(body.task);
  var component = String(body.component || '');
  var value = Number(body.value);
  if (GROUP_LETTERS.indexOf(letter) === -1) return { ok: false, error: 'invalid', message: 'اختار الجروب.' };
  if (!(task >= 1 && task <= 17)) return { ok: false, error: 'invalid', message: 'اختار التاسك.' };
  if (!(component in BULK_COMPONENTS)) return { ok: false, error: 'invalid', message: 'اختار نوع الدرجة.' };
  if (isNaN(value) || value < 0) return { ok: false, error: 'invalid', message: 'القيمة لازم تكون رقم صفر أو أكتر.' };
  if (component === 'main' && value > 70) return { ok: false, error: 'invalid', message: 'درجة التاسك من 70.' };
  if (component === 'attendance' && value > 15) return { ok: false, error: 'invalid', message: 'الحضور من 15.' };
  if ((component === 'feedback' || component === 'attitude') && value > 5) {
    return { ok: false, error: 'invalid', message: 'الدرجة دي من 5.' };
  }
  if (globalCancelledTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'cancelled', message: 'التاسك ده ملغي، مفيش درجات بتتسجل فيه.' };
  }
  if (globalOnlineTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'online', message: 'المحاضرة دي أونلاين، الدرجات مقفولة فيها.' };
  }
  var group = findGroup_(letter);
  if (!group || !group.sheetId) return { ok: false, error: 'no_sheet', message: 'شيت الجروب لسه مش مربوط.' };
  var sh = SpreadsheetApp.openById(group.sheetId).getSheetByName('grade sheet');
  if (!sh) return { ok: false, error: 'no_sheet', message: 'تاب grade sheet مش موجود في شيت الجروب.' };
  var codes = sh.getRange('B3:B1000').getValues();
  var col = ATTENDANCE_TASK_COLS[task];
  var count = 0;
  for (var i = 0; i < codes.length; i += 7) {
    if (/^[A-Z]\d+EDUR\d+$/.test(String(codes[i][0] || '').trim().toUpperCase())) {
      sh.getRange(col + (i + 3 + BULK_COMPONENTS[component])).setValue(value);
      count++;
    }
  }
  audit_(actor.email, 'bulkSet', 'Group ' + letter,
    component + ' Task ' + task + ' = ' + value + ' (' + count + ' طالب)');
  return { ok: true, group: letter, task: task, component: component, value: value, count: count };
}
function actionBulkSetValues_(actor, body) {
  if (!canWrite_(actor) && actor.role !== 'Coordinator') {
    return deny_('الأدوات الجماعية للكوردينيتور والإدارة بس.');
  }
  var letter = actor.role === 'Coordinator'
    ? String(actor.group || '').toUpperCase()
    : String(body.group || body.letter || '').toUpperCase();
  var task = Number(body.task);
  var component = String(body.component || '');
  var values = body.values || {};
  if (GROUP_LETTERS.indexOf(letter) === -1) return { ok: false, error: 'invalid', message: 'اختار الجروب.' };
  var isPre = component in PRE_COMPONENTS;
  if (!isPre && !(task >= 1 && task <= 17)) return { ok: false, error: 'invalid', message: 'اختار التاسك.' };
  if (!isPre && !(component in BULK_COMPONENTS)) return { ok: false, error: 'invalid', message: 'اختار نوع الدرجة.' };
  if (!isPre && globalCancelledTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'cancelled', message: 'التاسك ده ملغي، مفيش درجات بتتسجل فيه.' };
  }
  if (!isPre && globalOnlineTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'online', message: 'المحاضرة دي أونلاين، الدرجات مقفولة فيها.' };
  }
  var group = findGroup_(letter);
  if (!group || !group.sheetId) return { ok: false, error: 'no_sheet', message: 'شيت الجروب لسه مش مربوط.' };
  var sh = SpreadsheetApp.openById(group.sheetId).getSheetByName('grade sheet');
  if (!sh) return { ok: false, error: 'no_sheet', message: 'تاب grade sheet مش موجود في شيت الجروب.' };
  var codes = sh.getRange('B3:B1000').getValues();
  var col = ATTENDANCE_TASK_COLS[task];
  // تحقق من كل القيم الأول قبل أي كتابة، عشان قيمة غلط في النص
  // ما تسيبش نص الطلاب مكتوبين ونص لأ من غير ما حد يعرف.
  var writes = [];
  for (var i = 0; i < codes.length; i += 7) {
    var code = String(codes[i][0] || '').trim().toUpperCase();
    if (!/^[A-Z]\d+EDUR\d+$/.test(code)) continue;
    if (!(code in values)) continue;
    var raw = values[code];
    if (raw === '' || raw === null) { writes.push({ row: i, value: null }); continue; }
    var value = Number(raw);
    if (isNaN(value) || value < 0) return { ok: false, error: 'invalid', message: 'قيمة غلط عند ' + code };
    if ((component === 'main' || isPre) && value > 70) return { ok: false, error: 'invalid', message: 'الدرجة من 70 عند ' + code };
    if (component === 'attendance' && value > 15) return { ok: false, error: 'invalid', message: 'الحضور من 15 عند ' + code };
    if ((component === 'feedback' || component === 'attitude') && value > 5) {
      return { ok: false, error: 'invalid', message: 'الدرجة دي من 5 عند ' + code };
    }
    writes.push({ row: i, value: value });
  }
  var count = 0;
  writes.forEach(function (w) {
    var cell = isPre ? sh.getRange(w.row + 3, PRE_COMPONENTS[component] + 1)
      : sh.getRange(col + (w.row + 3 + BULK_COMPONENTS[component]));
    if (w.value === null) cell.clearContent();
    else cell.setValue(w.value);
    count++;
  });
  audit_(actor.email, 'bulkSet', 'Group ' + letter,
    component + ' Task ' + task + ' درجات فردية (' + count + ' طالب)');
  return { ok: true, group: letter, task: task, component: component, count: count };
}
function actionPostAnnouncement_(actor, body) {
  if (actor.role !== 'Owner' && actor.role !== 'Team Manager') {
    return deny_('الإعلانات للمالك أو التيم مانجر بس.');
  }
  var message = String(body.message || '').trim();
  if (!message) return { ok: false, error: 'invalid', message: 'اكتب نص الإعلان.' };
  ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'Announcements',
    ['id', 'message', 'createdBy', 'createdAt', 'status']);
  appendRow_('Announcements', [Utilities.getUuid(), message, actor.email, new Date().toISOString(), 'active']);
  audit_(actor.email, 'postAnnouncement', '', message);
  return { ok: true };
}
function actionListAnnouncements_() {
  var rows = [];
  try { rows = readRows_('Announcements'); } catch (e) { rows = []; }
  return { ok: true, announcements: rows
    .filter(function (r) { return r.status === 'active'; })
    .slice(-10).reverse()
    .map(function (r) { return { message: r.message, createdBy: r.createdBy, createdAt: r.createdAt }; }) };
}
function actionAttendanceStats_(actor, body) {
  var letter = isAdmin_(actor)
    ? String(body.letter || body.group || actor.group || '').trim().toUpperCase()
    : String(actor.group || '').trim().toUpperCase();
  var task = Number(body.task);
  if (GROUP_LETTERS.indexOf(letter) === -1) return { ok: false, error: 'invalid', message: 'مش مسند ليك جروب.' };
  if (!(task >= 1 && task <= 17)) return { ok: false, error: 'invalid', message: 'اختار التاسك الأول.' };
  var group = findGroup_(letter);
  if (!group || !group.sheetId) return { ok: false, error: 'no_sheet', message: 'شيت الجروب لسه مش مربوط.' };
  var sh = SpreadsheetApp.openById(group.sheetId).getSheetByName('grade sheet');
  if (!sh) return { ok: false, error: 'no_sheet', message: 'تاب grade sheet مش موجود في شيت الجروب.' };
  var lastRow = Math.max(3, sh.getLastRow());
  var names = sh.getRange('A3:A' + lastRow).getValues();
  var codes = sh.getRange('B3:B' + lastRow).getValues();
  var att = sh.getRange(ATTENDANCE_TASK_COLS[task] + '3:' + ATTENDANCE_TASK_COLS[task] + lastRow).getValues();
  var students = [];
  for (var i = 0; i < codes.length; i += 7) {
    var code = String(codes[i][0] || '').trim().toUpperCase();
    if (!/^[A-Z]\d+EDUR\d+$/.test(code)) continue;
    var raw = att[i + 1] ? att[i + 1][0] : '';
    students.push({ code: code, name: names[i][0], attendance: raw === '' ? null : Number(raw) });
  }
  var recorded = students.filter(function (x) { return x.attendance !== null; });
  var present = recorded.filter(function (x) { return x.attendance > 0; }).length;
  return { ok: true, group: letter, task: task, total: students.length,
    recorded: recorded.length, present: present, absent: recorded.length - present,
    students: students };
}
function actionMarkAttendance_(actor, body) {
  // الـCadre Manager متابعة بس: ما يسجلش حضور لأي جروب.
  if (actor.role === 'Cadre Manager') {
    return deny_('الـCadre Manager متابعة بس، تسجيل الحضور للكادر والكوردينيتور والإدارة.');
  }
  var letter = isAdmin_(actor)
    ? String(body.letter || actor.group || '').trim().toUpperCase()
    : String(actor.group || '').trim().toUpperCase();
  if (GROUP_LETTERS.indexOf(letter) === -1) {
    return { ok: false, error: 'invalid', message: 'مش مسند ليك جروب.' };
  }
  var task = Number(body.task);
  if (!(task >= 1 && task <= 17)) {
    return { ok: false, error: 'invalid', message: 'اختار التاسك الأول.' };
  }
  if (globalOnlineTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'online', message: 'المحاضرة دي أونلاين، الحضور مش بيتحسب.' };
  }
  if (globalCancelledTasks_().indexOf(task) !== -1) {
    return { ok: false, error: 'cancelled', message: 'التاسك ده ملغي.' };
  }
  var group = findGroup_(letter);
  if (!group || !group.sheetId) {
    return { ok: false, error: 'no_sheet', message: 'شيت الجروب لسه مش مربوط.' };
  }
  var number = String(body.number == null ? '' : body.number).trim();
  var code = String(body.code || '').trim().toUpperCase();
  if (!code && /^\d+$/.test(number)) {
    code = letter + Number(number) + 'EDUR' + (group.round || DEFAULT_ROUND);
  }
  if (!/^[A-Z]\d+EDUR\d+$/.test(code)) {
    return { ok: false, error: 'invalid', message: 'اكتب رقم الطالب بس، مثال 1 أو 20.' };
  }
  if (typeof body.present !== 'boolean') {
    return { ok: false, error: 'invalid', message: 'حدد حاضر ولا غائب.' };
  }
  var present = body.present;
  var ss = SpreadsheetApp.openById(group.sheetId);
  var sh = ss.getSheetByName('grade sheet');
  if (!sh) return { ok: false, error: 'no_sheet', message: 'تاب grade sheet مش موجود في شيت الجروب.' };
  var codes = sh.getRange('B3:B1000').getValues();
  var row = -1;
  for (var i = 0; i < codes.length; i += 7) {
    if (String(codes[i][0]).trim().toUpperCase() === code) { row = i + 3; break; }
  }
  if (row === -1) {
    return { ok: false, error: 'not_found', message: 'الطالب ' + code + ' مش موجود في جروب ' + letter + '.' };
  }
  var name = sh.getRange(row, 1).getValue();
  sh.getRange(ATTENDANCE_TASK_COLS[task] + (row + 1)).setValue(present ? 15 : 0);
  // الـAttitude يتسجل مع الحضور: الحاضر ياخد 5 والغائب 0
  sh.getRange(ATTENDANCE_TASK_COLS[task] + (row + 3)).setValue(present ? 5 : 0);
  audit_(actor.email, 'markAttendance', code,
    'Group ' + letter + ' Task ' + task + (present ? ' حاضر' : ' غائب'));
  return { ok: true, code: code, name: name, task: task, present: present, group: letter };
}

var TASK_COL_INDEX = {1:6,2:7,3:9,4:10,5:12,6:13,7:15,8:16,9:17,10:18,11:21,12:22,13:24,14:25,15:28,16:29,17:30};
var PRE_COMPONENTS = { preAutocad: 2, preDialux: 3, preExcel: 4 };
function actionGroupGrades_(actor, body) {
  // الدرجات للكوردينيتور (جروبه) والإدارة؛ الكادر حضور بس.
  if (actor.role === 'Cadre') {
    return deny_('درجات الجروب للكوردينيتور والإدارة بس. مكانك موقع الحضور.');
  }
  var letter = isAdmin_(actor)
    ? String(body.letter || body.group || actor.group || '').trim().toUpperCase()
    : String(actor.group || '').trim().toUpperCase();
  if (GROUP_LETTERS.indexOf(letter) === -1) return { ok: false, error: 'invalid', message: 'مش مسند ليك جروب.' };
  var group = findGroup_(letter);
  if (!group || !group.sheetId) return { ok: false, error: 'no_sheet', message: 'شيت الجروب لسه مش مربوط.' };
  var sh = SpreadsheetApp.openById(group.sheetId).getSheetByName('grade sheet');
  if (!sh) return { ok: false, error: 'no_sheet', message: 'تاب grade sheet مش موجود في شيت الجروب.' };
  var lastRow = Math.max(3, sh.getLastRow());
  var values = sh.getRange(3, 1, lastRow - 2, 31).getValues();
  var keys = ['main','attendance','feedback','attitude','quiz','bonus'];
  var students = [];
  for (var i = 0; i + 6 < values.length + 1 && i < values.length; i += 7) {
    var code = String(values[i][1] || '').trim().toUpperCase();
    if (!/^[A-Z]\d+EDUR\d+$/.test(code)) continue;
    var tasks = {};
    for (var t = 1; t <= 17; t++) {
      var c = TASK_COL_INDEX[t]; var task = {};
      for (var k = 0; k < 6; k++) {
        var raw = values[i + k] ? values[i + k][c] : '';
        task[keys[k]] = (raw === '' || raw === null) ? null : Number(raw);
      }
      tasks[t] = task;
    }
    students.push({ code: code, name: values[i][0],
      pre: [values[i][2], values[i][3], values[i][4]].map(function (v) {
        return (v === '' || v === null) ? null : Number(v); }),
      tasks: tasks });
  }
  return { ok: true, group: letter, round: group.round || DEFAULT_ROUND, students: students };
}

function audit_(actorEmail, action, target, details) {
  appendRow_('Audit', [new Date().toISOString(), actorEmail, action, target, details]);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ===================== داش بورد المالك الخاصة (Eduneers-Dashboard) =====================
   خمس تابات: المناديب | المتدربين | الكوردينتور | الكوادر | Eduneers Team.
   الدخول للمالك فقط: كل أكشن هنا بيتحقق isOwner_ في السيرفر، وأي دور تاني
   (حتى CO-Founder وTeam Manager) بيترفض، مش مجرد إخفاء من الشاشة.
   البيانات ما بتتكتبش في كود الموقع: القراءة والكتابة حياً من الشيتات.

   تاب المناديب مصدره الشيت الأصلي المملي «بيانات طلبة كهرباء 2026-2027 —
   نفس الأصلي مملية» (النسخة المحوّلة Google Sheets، الأصل Excel ما اتلمسش)،
   تبويب «2026-2027»: صف لكل جامعة/قسم، ولكل دفعة 1-4 اسم المندوب
   وعمود «مندوب/كادر» ورقمه وعدد الدفعة، وبعدهم الكوادر المطلوبة والأسر
   المؤثرة والايفنت والاعتماد والتارجت والحجز. حالة كل دفعة من لون خليتها
   حسب تبويب «شرح الألوان» (أخضر مؤكد، أصفر محتاج تأكيد، وردي ناقص،
   أحمر ما عرفناش نوصلهم، رمادي غامق الدفعة مش موجودة وما تتحسبش في
   الاكتمال). كل تعديل يتكتب في نفس خلايا الشيت ويتقرأ تاني للتأكد قبل
   «تم»، ويتسجل في Audit بالعربي (من غير أرقام فون كاملة في السجل).

   تابات المتدربين والكوردينتور والكوادر: الشيتات لسه ما وصلتش، فالداش بورد
   بتحفظ لينكات الربط بس (شيت لكل جروب A-Z للمتدربين، وشيت مشترك واحد
   للكوردينتور والكوادر) في Settings، وتفعيل البيانات يستنى شكل الأعمدة.
   قواعد الألوان المتفق عليها لما الشيتات توصل: أصفر = محوّل، يظهر ويتحسب
   في جروبه الحالي بس بعلامة «محوّل من X»؛ أحمر = منسحب، مخفي ومش بيتحسب
   إلا بفلتر «إظهار المنسحبين»؛ من غير لون = جروبه فعلاً. */

var DASH_REPS_SHEET_ID = '1sW-ERVy9VGhtVcngl9RvqfCyMD8Yue_Q4tp2F_aSgR0';
var DASH_TAB_ORIGINAL = '2026-2027';
var DASH_TAB_FALLBACK = '49 2026-2027';
var DASH_YEARS = ['أولى', 'تانية', 'تالتة', 'رابعة'];
/* حقول الجامعة الإضافية في الشيت الأصلي: المفتاح، العمود (1-based)، العنوان.
   الأعمدة T لحد AG حسب بنية «2026-2027»، واكتشافها بالعنوان وقت القراءة
   بيقدّم على الرقم لو ترتيب الأعمدة اتغير. */
var DASH_EXTRA_FIELDS = [
  { key: 'cadres2', col: 20, label: 'كوادر مطلوبة — دفعة تانية', match: 'كوادر مطلوبة' },
  { key: 'cadres3', col: 21, label: 'كوادر مطلوبة — دفعة تالتة', match: '' },
  { key: 'coordinators4', col: 22, label: 'منسقين من دفعة رابعة', match: 'منسقين' },
  { key: 'families', col: 23, label: 'الأسر المؤثرة', match: 'الأسر المؤثرة' },
  { key: 'event', col: 24, label: 'الايفنت المطلوب', match: 'الايفنت المطلوب' },
  { key: 'eventDate', col: 25, label: 'الموعد المقترح', match: 'الموعد المقترح' },
  { key: 'accreditation', col: 26, label: 'اعتماد التدريب كتدريب صيفي', match: 'اعتماد التدريب' },
  { key: 'notes', col: 27, label: 'ملاحظات', match: 'ملاحظات' },
  { key: 'target2', col: 28, label: 'تارجت دبلومة 2027 — دفعة تانية', match: 'التارجت' },
  { key: 'target3', col: 29, label: 'تارجت دبلومة 2027 — دفعة تالتة', match: '' },
  { key: 'target4', col: 30, label: 'تارجت دبلومة 2027 — دفعة رابعة', match: '' },
  { key: 'targetTotal', col: 31, label: 'تارجت دبلومة 2027 — الإجمالي', match: '' },
  { key: 'bookings', col: 32, label: 'أعداد الحجز حتى الآن', match: 'أعداد الحجز' },
  { key: 'roundsTotal', col: 33, label: 'الإجمالي في راوند 7 وراوند 8', match: 'راوند 7' }
];

function dashDeny_() {
  return deny_('الداش بورد دي للمالك بس.');
}

function getSetting_(key) {
  try {
    var rows = readRows_('Settings');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].key === key) return rows[i].value;
    }
  } catch (e) { /* تاب الإعدادات لسه ما اتعملش، شغّل setup */ }
  return '';
}

function setSetting_(actor, key, value) {
  var sheet = ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), 'Settings',
    ['key', 'value', 'updatedBy', 'updatedAt']);
  var rows = readRows_('Settings');
  var found = null;
  rows.forEach(function (r) { if (r.key === key) found = r; });
  var values = [key, value, actor.email, new Date().toISOString()];
  if (found) writeRow_('Settings', found._row, values);
  else sheet.appendRow(values);
}

function dashLinks_() {
  var trainees = {};
  GROUP_LETTERS.forEach(function (letter) {
    trainees[letter] = getSetting_('dashboardTraineeSheet' + letter) || '';
  });
  return { trainees: trainees, staff: getSetting_('dashboardStaffSheet') || '' };
}

function openRepsSheet_() {
  var id = getSetting_('dashboardRepsSheetId') || DASH_REPS_SHEET_ID;
  if (id === '1Q5k7xGtmHTZBySWFgPf_cESnUROKOMvC-IdDMcS4pr4') id = DASH_REPS_SHEET_ID;
  var ss = SpreadsheetApp.openById(id);
  var sheet = ss.getSheetByName(DASH_TAB_ORIGINAL) || ss.getSheetByName(DASH_TAB_FALLBACK);
  if (!sheet) throw new Error('missing_tabs');
  return { ss: ss, sheet: sheet, id: id };
}

/* حساب النشر الفعلي اللي الـBackend شغال بيه، عشان رسالة الصلاحية
   تسمّي الحساب اللي لازم الشيت يتشارك معاه Editor بالضبط. */
function dashBackendAccount_() {
  try {
    var email = Session.getEffectiveUser().getEmail();
    return email ? String(email) : '';
  } catch (e) { return ''; }
}

function dashSheetError_(err) {
  var detail = err && err.message ? String(err.message) : '';
  var account = dashBackendAccount_();
  if (detail === 'missing_tabs') {
    return {
      ok: false, error: 'sheet_tab_missing',
      message: 'وصلت لشيت «بيانات طلبة كهرباء 2026-2027 — نفس الأصلي مملية» ' +
        'بس تبويب «2026-2027» مش موجود بنفس الاسم. رجّع اسم التبويب ' +
        'زي ما هو ودوس «إعادة المحاولة».'
    };
  }
  return {
    ok: false, error: 'sheet_access',
    message: 'مش قادر أوصل لشيت «بيانات طلبة كهرباء 2026-2027 — نفس الأصلي مملية» ' +
      'من حساب الـBackend' + (account ? ' (' + account + ')' : '') +
      '. شارك النسخة المحوّلة بصلاحية Editor مع الحساب ده بالضبط' +
      (account ? '' : ' (الحساب اللي عمل نشر الـApps Script)') +
      ' ودوس «إعادة المحاولة».' +
      (detail ? ' تفاصيل الخادم: ' + detail : '')
  };
}

function dashCleanName_(name) {
  var text = String(name == null ? '' : name).trim();
  if (/مطلوب|لسه ما وصلناش|غير معروف/.test(text)) return '';
  return text;
}

function dashCellText_(value) {
  if (value == null) return '';
  if (value instanceof Date) {
    var m = value.getMonth() + 1, d = value.getDate();
    return value.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' +
      (d < 10 ? '0' : '') + d;
  }
  return String(value).trim();
}

/* حالة اللون من خلفية الخلية حسب «شرح الألوان» في الشيت الأصلي. */
function dashColorStatus_(bg) {
  var hex = String(bg || '').trim().toLowerCase();
  if (!hex || hex === '#ffffff' || hex === 'white') {
    return { key: 'not_started', label: 'لسه ما اشتغلناش عليها' };
  }
  var m = hex.match(/^#([0-9a-f]{6})$/);
  if (!m) return { key: 'not_started', label: 'لسه ما اشتغلناش عليها' };
  var r = parseInt(m[1].slice(0, 2), 16);
  var g = parseInt(m[1].slice(2, 4), 16);
  var b = parseInt(m[1].slice(4, 6), 16);
  var max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min <= 18) { /* رمادي: غامق = الدفعة مش موجودة، فاتح = فاضي */
    return max <= 170
      ? { key: 'not_exists', label: 'الدفعة مش موجودة في الجامعة دي' }
      : { key: 'not_started', label: 'لسه ما اشتغلناش عليها' };
  }
  if (g >= r && g >= b && g - min >= 15) {
    return { key: 'confirmed', label: 'بيانات مؤكدة' };
  }
  if (r >= 220 && g >= 190 && r - b >= 30 && g - b >= 20) { /* أصفر فاتح */
    return { key: 'needs_confirm', label: 'محتاجة تأكيد' };
  }
  if (r >= 180 && g <= 120 && b <= 120) { /* أحمر واضح */
    return { key: 'unreachable', label: 'ما عرفناش نوصلهم' };
  }
  if (r >= 200 && g >= 120 && b >= 120) { /* وردي فاتح */
    return { key: 'incomplete', label: 'بيانات ناقصة' };
  }
  if (r > g && r > b) return { key: 'incomplete', label: 'بيانات ناقصة' };
  return { key: 'not_started', label: 'لسه ما اشتغلناش عليها' };
}

/* اكتشاف الأعمدة من صفّي العناوين، والأرقام الثابتة احتياطي بس. */
function dashDetectColumns_(values) {
  var subRow = -1;
  for (var r = 0; r < Math.min(values.length, 6); r++) {
    var joined = values[r].map(function (v) { return dashCellText_(v); }).join('|');
    if (joined.indexOf('مندوب/كادر') !== -1 || joined.indexOf('اسم مندوب') !== -1) {
      subRow = r; break;
    }
  }
  if (subRow === -1) subRow = 1;
  var head = values[subRow - 1] || [];
  var sub = values[subRow] || [];
  function findCol_(text, fallback) {
    for (var c = 0; c < Math.max(head.length, sub.length); c++) {
      if (dashCellText_(sub[c]).indexOf(text) !== -1 ||
          dashCellText_(head[c]).indexOf(text) !== -1) return c;
    }
    return fallback;
  }
  var nameCols = [];
  for (var c = 0; c < sub.length; c++) {
    if (dashCellText_(sub[c]).indexOf('اسم مندوب') !== -1) nameCols.push(c);
  }
  if (nameCols.length !== 4) nameCols = [3, 7, 11, 15];
  var extra = {};
  DASH_EXTRA_FIELDS.forEach(function (f) {
    extra[f.key] = f.match ? findCol_(f.match, f.col - 1) : f.col - 1;
  });
  /* أعمدة متتابعة بعد عمود معروف: الكوادر والتارجت بتكمل من أول عمودها. */
  extra.cadres3 = extra.cadres2 + 1;
  extra.coordinators4 = extra.cadres2 + 2;
  extra.target3 = extra.target2 + 1;
  extra.target4 = extra.target2 + 2;
  extra.targetTotal = extra.target2 + 3;
  return {
    dataStart: subRow + 1,
    index: findCol_('م', 0),
    university: findCol_('الجامعة', 1),
    department: findCol_('القسم', 2),
    cohorts: nameCols.map(function (c) {
      return { name: c, role: c + 1, phone: c + 2, size: c + 3 };
    }),
    extra: extra
  };
}

function dashIsTotalRow_(name) {
  return /إجمالي|المجموع|total/i.test(name);
}

function dashBuildUniversities_(book) {
  var range = book.sheet.getDataRange();
  var values = range.getValues();
  var backgrounds = [];
  try { backgrounds = range.getBackgrounds(); } catch (e) { backgrounds = []; }
  var cols = dashDetectColumns_(values);
  var universities = [];

  for (var r = cols.dataStart; r < values.length; r++) {
    var row = values[r];
    var name = dashCellText_(row[cols.university]);
    if (!name || dashIsTotalRow_(name)) continue;
    var department = dashCellText_(row[cols.department]);
    var cohorts = DASH_YEARS.map(function (year, i) {
      var cc = cols.cohorts[i];
      var bgRow = backgrounds[r] || [];
      var status = dashColorStatus_(bgRow[cc.name]);
      if (status.key === 'not_started') {
        var alt = dashColorStatus_(bgRow[cc.phone]);
        if (alt.key !== 'not_started') status = alt;
      }
      var repName = dashCleanName_(dashCellText_(row[cc.name]));
      return {
        year: year,
        name: repName,
        role: dashCellText_(row[cc.role]),
        phone: dashCellText_(row[cc.phone]),
        size: dashCellText_(row[cc.size]),
        link: '',
        notes: '',
        status: status.label,
        statusKey: status.key,
        exists: status.key !== 'not_exists',
        known: !!repName
      };
    });
    var extra = {};
    DASH_EXTRA_FIELDS.forEach(function (f) {
      extra[f.key] = dashCellText_(row[cols.extra[f.key]]);
    });
    var hasData = cohorts.some(function (c) { return c.name || c.phone || c.size; }) ||
      DASH_EXTRA_FIELDS.some(function (f) { return !!extra[f.key]; });
    var numbered = /^\d+$/.test(dashCellText_(row[cols.index]));
    /* صف عنوان قسم (حكومية/خاصة…) من غير رقم ومن غير بيانات: مش جامعة. */
    if (!numbered && !hasData) continue;
    var existing = cohorts.filter(function (c) { return c.exists; });
    universities.push({
      id: 'row' + (r + 1),
      row: r + 1,
      name: name,
      department: department,
      type: department,
      priority: '',
      responsible: '',
      cohorts: cohorts,
      extra: extra,
      totalCohorts: existing.length,
      knownReps: existing.filter(function (c) { return c.known; }).length,
      knownSizes: existing.filter(function (c) { return dashSizeNumber_(c.size) > 0; }).length
    });
  }
  return universities;
}


/** عدد دفعة صالح: أول رقم بس (220 / 217 = 220 مش 220217)، وفي مدى 1-5000. */
function dashSizeNumber_(size) {
  var w = String(size || '').replace(/[٠-٩]/g, function (d) {
    return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  }).replace(/[,،\s]/g, '');
  var m = w.match(/\d+/);
  if (!m) return 0;
  var n = Number(m[0]);
  return n >= 1 && n <= 5000 ? n : 0;
}

function dashPayload_(book) {
  return {
    ok: true,
    source: 'original2027',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/' + book.id + '/edit',
    universities: dashBuildUniversities_(book),
    links: dashLinks_()
  };
}

function actionDashReps_(actor) {
  if (!isOwner_(actor)) return dashDeny_();
  try {
    return dashPayload_(openRepsSheet_());
  } catch (e) {
    return dashSheetError_(e);
  }
}

function dashFindUniversity_(book, id, name, department) {
  var unis = dashBuildUniversities_(book);
  var i;
  if (id) {
    for (i = 0; i < unis.length; i++) if (unis[i].id === id) return unis[i];
  }
  for (i = 0; i < unis.length; i++) {
    if (unis[i].name === name &&
        (!department || unis[i].department === department)) return unis[i];
  }
  return null;
}

function dashMaskPhone_(phone) {
  var text = String(phone || '').trim();
  if (!text) return 'من غير رقم';
  return 'رقم آخره ' + text.replace(/\D/g, '').slice(-3);
}

function dashValidateRep_(body) {
  var university = String(body.university || '').trim();
  var year = String(body.year || '').trim();
  if (!university && !body.universityId) return { error: 'اسم الجامعة مطلوب.' };
  if (DASH_YEARS.indexOf(year) === -1) return { error: 'اختار الدفعة: أولى أو تانية أو تالتة أو رابعة.' };
  var size = String(body.size == null ? '' : body.size).trim();
  if (size && !/^[0-9٠-٩,،\s\-–+]+$/.test(size)) {
    return { error: 'عدد الدفعة أرقام، أو سيبه فاضي لو غير معروف.' };
  }
  var phone = String(body.phone || '').trim();
  if (phone && !/^[0-9+\s\n\-()]+$/.test(phone)) {
    return { error: 'رقم الفون أرقام بس، وكل رقم في سطر لو أكتر من رقم.' };
  }
  var role = String(body.role || '').trim();
  if (role.length > 40) return { error: 'الصفة طويلة زيادة.' };
  return {
    university: university, universityId: String(body.universityId || ''),
    department: String(body.department || '').trim(),
    year: year, size: size, phone: phone, link: '', role: role,
    name: String(body.name || '').trim(), notes: String(body.notes || '').trim()
  };
}

/* حفظ مندوب دفعة في خلاياه في الشيت الأصلي، مع قراءة تأكيد. */
function dashWriteRep_(actor, book, v) {
  var uni = dashFindUniversity_(book, v.universityId, v.university, v.department);
  if (!uni) return { ok: false, error: 'not_found', message: 'الجامعة دي مش موجودة في الشيت.' };
  var idx = DASH_YEARS.indexOf(v.year);
  var before = uni.cohorts[idx];
  var values = book.sheet.getDataRange().getValues();
  var cols = dashDetectColumns_(values);
  var cc = cols.cohorts[idx];
  book.sheet.getRange(uni.row, cc.name + 1, 1, 4)
    .setValues([[v.name, v.role, v.phone, v.size]]);
  if (v.notes !== (uni.extra.notes || '')) {
    book.sheet.getRange(uni.row, cols.extra.notes + 1).setValue(v.notes);
  }
  var afterUni = dashFindUniversity_(book, uni.id, uni.name, uni.department);
  var after = afterUni && afterUni.cohorts[idx];
  if (!after || after.name !== v.name || after.phone !== v.phone ||
      after.size !== v.size || after.role !== v.role) {
    return { ok: false, error: 'verify_failed',
      message: 'الكتبة ما اتأكدتش من الشيت. افتح الشيت واتأكد بنفسك قبل ما تعيد.' };
  }
  return { ok: true, before: before, after: after, university: afterUni };
}

function dashAuditRep_(actor, action, v, before) {
  var parts = [];
  if (!before || before.name !== v.name) {
    parts.push('الاسم «' + ((before && before.name) || 'غير معروف') + '» ← «' + (v.name || 'غير معروف') + '»');
  }
  if (!before || before.role !== v.role) {
    parts.push('الصفة ' + ((before && before.role) || 'من غير') + ' ← ' + (v.role || 'من غير'));
  }
  if (!before || before.phone !== v.phone) {
    parts.push('الفون ' + dashMaskPhone_(before && before.phone) + ' ← ' + dashMaskPhone_(v.phone));
  }
  if (!before || before.size !== v.size) {
    parts.push('عدد الدفعة ' + ((before && before.size) || 'غير معروف') + ' ← ' + (v.size || 'غير معروف'));
  }
  if (v.notes) parts.push('ملاحظات الجامعة اتحدّثت');
  audit_(actor.email, action, v.university + ' — دفعة ' + v.year,
    parts.length ? parts.join('، ') : 'حفظ من غير تغيير فعلي');
}

function actionDashRepSave_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var v = dashValidateRep_(body);
  if (v.error) return { ok: false, error: 'invalid', message: v.error };
  try {
    var book = openRepsSheet_();
    var written = dashWriteRep_(actor, book, v);
    if (!written.ok) return written;
    if (!v.university) v.university = written.university.name;
    dashAuditRep_(actor, 'dashRepSave', v, written.before);
    return dashPayload_(book);
  } catch (e) {
    return dashSheetError_(e);
  }
}

function actionDashRepDelete_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var university = String(body.university || '').trim();
  var year = String(body.year || '').trim();
  if (DASH_YEARS.indexOf(year) === -1) {
    return { ok: false, error: 'invalid', message: 'اختار الدفعة.' };
  }
  try {
    var book = openRepsSheet_();
    var uni = dashFindUniversity_(book, String(body.universityId || ''), university,
      String(body.department || '').trim());
    if (!uni) return { ok: false, error: 'not_found', message: 'الجامعة دي مش موجودة في الشيت.' };
    var current = uni.cohorts[DASH_YEARS.indexOf(year)];
    if (!current.name) {
      return { ok: false, error: 'not_found', message: 'مفيش مندوب مسجل للدفعة دي أصلاً.' };
    }
    if (String(body.confirmName || '').trim() !== current.name) {
      return { ok: false, error: 'confirm_mismatch',
        message: 'للحذف اكتب اسم المندوب بالظبط: «' + current.name + '».' };
    }
    var cleared = { university: uni.name, universityId: uni.id,
      department: uni.department, year: year, name: '', phone: '',
      size: current.size, link: '', notes: uni.extra.notes || '', role: '' };
    var written = dashWriteRep_(actor, book, cleared);
    if (!written.ok) return written;
    audit_(actor.email, 'dashRepDelete', uni.name + ' — دفعة ' + year,
      'اتحذف المندوب «' + current.name + '» وبيانات تواصله، وعدد الدفعة فضل ' +
      (current.size || 'غير معروف'));
    return dashPayload_(book);
  } catch (e) {
    return dashSheetError_(e);
  }
}

function dashExtraFromBody_(body, current) {
  var extra = {};
  var src = (body && body.extra) || {};
  DASH_EXTRA_FIELDS.forEach(function (f) {
    extra[f.key] = src[f.key] != null
      ? String(src[f.key]).trim()
      : ((current && current[f.key]) || '');
  });
  return extra;
}

function dashWriteExtra_(book, row, extra) {
  var values = book.sheet.getDataRange().getValues();
  var cols = dashDetectColumns_(values);
  DASH_EXTRA_FIELDS.forEach(function (f) {
    book.sheet.getRange(row, cols.extra[f.key] + 1).setValue(extra[f.key]);
  });
}

function actionDashAddUniversity_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var name = String(body.name || '').trim();
  if (!name) return { ok: false, error: 'invalid', message: 'اسم الجامعة مطلوب.' };
  var department = String(body.department || body.type || '').trim();
  try {
    var book = openRepsSheet_();
    var unis = dashBuildUniversities_(book);
    if (unis.some(function (u) {
      return u.name === name && u.department === department;
    })) {
      return { ok: false, error: 'duplicate', message: 'الجامعة دي موجودة في الشيت أصلاً.' };
    }
    var values = book.sheet.getDataRange().getValues();
    var cols = dashDetectColumns_(values);
    var maxIndex = 0;
    unis.forEach(function (u) {
      var n = parseInt(dashCellText_(values[u.row - 1][cols.index]), 10);
      if (!isNaN(n) && n > maxIndex) maxIndex = n;
    });
    var row = [];
    for (var c = 0; c < 34; c++) row.push('');
    row[cols.index] = maxIndex + 1;
    row[cols.university] = name;
    row[cols.department] = department;
    book.sheet.appendRow(row);
    var check = dashFindUniversity_(book, '', name, department);
    if (!check || check.cohorts.length !== 4) {
      return { ok: false, error: 'verify_failed',
        message: 'إضافة الجامعة ما اتأكدتش من الشيت. افتح الشيت واتأكد بنفسك.' };
    }
    var extra = dashExtraFromBody_(body, null);
    if (DASH_EXTRA_FIELDS.some(function (f) { return !!extra[f.key]; })) {
      dashWriteExtra_(book, check.row, extra);
    }
    audit_(actor.email, 'dashAddUniversity', name,
      'جامعة جديدة' + (department ? ' — ' + department : ''));
    return dashPayload_(book);
  } catch (e) {
    return dashSheetError_(e);
  }
}

function actionDashUniversitySave_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var oldName = String(body.oldName || '').trim();
  var name = String(body.name || '').trim();
  if (!name || (!oldName && !body.universityId)) {
    return { ok: false, error: 'invalid', message: 'اسم الجامعة مطلوب.' };
  }
  var department = String(body.department != null ? body.department : (body.type || '')).trim();
  try {
    var book = openRepsSheet_();
    var uni = dashFindUniversity_(book, String(body.universityId || ''), oldName,
      String(body.oldDepartment || '').trim());
    if (!uni) return { ok: false, error: 'not_found', message: 'الجامعة دي مش موجودة في الشيت.' };
    var unis = dashBuildUniversities_(book);
    if (unis.some(function (u) {
      return u.id !== uni.id && u.name === name && u.department === department;
    })) {
      return { ok: false, error: 'duplicate', message: 'في جامعة تانية بنفس الاسم والقسم.' };
    }
    var values = book.sheet.getDataRange().getValues();
    var cols = dashDetectColumns_(values);
    book.sheet.getRange(uni.row, cols.university + 1).setValue(name);
    book.sheet.getRange(uni.row, cols.department + 1).setValue(department);
    var extra = dashExtraFromBody_(body, uni.extra);
    dashWriteExtra_(book, uni.row, extra);
    var check = dashFindUniversity_(book, uni.id, name, department);
    if (!check || check.name !== name) {
      return { ok: false, error: 'verify_failed',
        message: 'تعديل الجامعة ما اتأكدش من الشيت. افتح الشيت واتأكد بنفسك.' };
    }
    audit_(actor.email, 'dashUniversitySave', name,
      (name !== uni.name ? 'الاسم «' + uni.name + '» ← «' + name + '»، ' : '') +
      (department ? 'القسم ' + department : 'من غير قسم') +
      '، وحقول الكوادر والتارجت والحجز اتحدّثت من الداش بورد');
    return dashPayload_(book);
  } catch (e) {
    return dashSheetError_(e);
  }
}


/* ---------- تاب Eduneers Team ----------
   مصدرها شيت «Copy of Eduneers Team 2027 (Responses)» تبويب
   «Form Responses 1» (gid=272191151): ردود فورم المتقدمين، 14 عمود.
   ده شيت متقدمين مش شيت الكوردينتور/الكوادر المشترك: مفيهوش دور ولا
   حالة قبول، والجروب فيه «كنت في جروب ايه؟» أي الجروب السابق. */
var DASH_TEAM_SHEET_ID = '1wgkzeJAwLmBzcp3jI4FW_bE0jve06CMHdj7iprNaX5w';
var DASH_TEAM_TAB_GID = 272191151;
var DASH_TEAM_TAB_NAME = 'Form Responses 1';
var DASH_TEAM_FIELDS = ['timestamp', 'name', 'email', 'university', 'gradYear',
  'photo', 'group', 'top10', 'rank', 'military', 'phone', 'volunteer',
  'why', 'qualifications'];
var DASH_TEAM_HEADERS = ['Timestamp', 'Name', 'Email', 'الجامعة', 'سنة التخرج',
  'Kindly upload personal photo', 'كنت في جروب ايه؟',
  'هل ترتيبك من ال ١٠ الاوائل علي الجروب علي الدبلومة كاملة؟',
  'ترتيبك من 1 إلى 10 ', 'موقفك من التجنيد (للذكور)',
  'Phone number (واتس اب)', 'هل انضميت الي احد الانشطة التطوعية في جامعتك؟',
  'لماذا تريد الانضمام الي تيم الشركة؟',
  'من وجهة نظرك ما هي مؤهلاتك الشخصية التي تميزك عن المرشحين الأخرين؟'];
var DASH_TEAM_LABELS = { name: 'الاسم', email: 'الإيميل', university: 'الجامعة',
  gradYear: 'سنة التخرج', photo: 'الصورة', group: 'الجروب السابق',
  top10: 'من الأوائل', rank: 'الترتيب', military: 'التجنيد', phone: 'الموبايل',
  volunteer: 'التطوع', why: 'سبب الانضمام', qualifications: 'المؤهلات' };

function openTeamSheet_() {
  var id = getSetting_('dashboardTeamSheetId') || DASH_TEAM_SHEET_ID;
  var ss = SpreadsheetApp.openById(id);
  var sheet = null;
  if (ss.getSheets) {
    var all = ss.getSheets();
    for (var i = 0; i < all.length; i++) {
      if (all[i].getSheetId && all[i].getSheetId() === DASH_TEAM_TAB_GID) sheet = all[i];
    }
  }
  if (!sheet) sheet = ss.getSheetByName(DASH_TEAM_TAB_NAME);
  if (!sheet) throw new Error('missing_team_tab');
  var headers = sheet.getRange(1, 1, 1, DASH_TEAM_HEADERS.length).getValues()[0]
    .map(function (h) { return String(h == null ? '' : h); });
  if (headers[1] !== 'Name' || headers[10].indexOf('Phone') !== 0) {
    throw new Error('team_headers_mismatch');
  }
  return sheet;
}

function dashTeamError_(err) {
  var detail = err && err.message ? String(err.message) : '';
  var account = dashBackendAccount_();
  return {
    ok: false, error: 'sheet_access',
    message: 'مش قادر أوصل لشيت Eduneers Team من حساب الـBackend' +
      (account ? ' (' + account + ')' : '') +
      '. شارك الشيت بصلاحية Editor مع الحساب ده بالضبط، واتأكد إن تبويب ' +
      '«Form Responses 1» موجود بنفس أعمدته.' +
      (detail ? ' تفاصيل الخادم: ' + detail : '')
  };
}

function dashTeamPeople_(sheet) {
  var values = sheet.getDataRange().getValues();
  var people = [];
  for (var r = 1; r < values.length; r++) {
    if (!values[r].join('')) continue;
    var person = { row: r + 1 };
    for (var c = 0; c < DASH_TEAM_FIELDS.length; c++) {
      var v = values[r][c];
      person[DASH_TEAM_FIELDS[c]] = v instanceof Date
        ? v.toISOString() : String(v == null ? '' : v).trim();
    }
    people.push(person);
  }
  return people;
}

function dashTeamPayload_(sheet) {
  return { ok: true, team: dashTeamPeople_(sheet) };
}

function actionDashTeam_(actor) {
  if (!isOwner_(actor)) return dashDeny_();
  try {
    return dashTeamPayload_(openTeamSheet_());
  } catch (e) {
    return dashTeamError_(e);
  }
}

/* صور المتقدمين: ملفات Drive بتاعة الفورم مش مشاركة «أي حد معاه
   اللينك»، فالمتصفح ما يقدرش يعرضها مباشرة (بيتحول لصفحة دخول
   Google). الحل: الخادم يجيب الصورة بحساب النشر اللي ليه أكسيس
   ويرجعها data URI، من غير ما الصور تبقى عامة. للمالك بس،
   ولازم الـfileId يكون موجود فعلاً في عمود صور الفورم. */
function driveFileId_(url) {
  var m = String(url || '').match(/[?&]id=([\w-]+)/) ||
    String(url || '').match(/\/d\/([\w-]+)/);
  return m ? m[1] : '';
}

function actionDashTeamPhoto_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var fileId = String((body && body.fileId) || '').trim();
  if (!/^[\w-]{10,}$/.test(fileId)) {
    return { ok: false, error: 'bad_photo', message: 'لينك الصورة مش صالح.' };
  }
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get('teamphoto_' + fileId);
    if (cached) return { ok: true, dataUri: cached };

    var sheet = openTeamSheet_();
    var photos = sheet.getRange(2, 6, Math.max(sheet.getLastRow() - 1, 1), 1)
      .getValues();
    var known = false;
    for (var i = 0; i < photos.length; i++) {
      if (driveFileId_(photos[i][0]) === fileId) { known = true; break; }
    }
    if (!known) {
      return { ok: false, error: 'photo_not_found',
        message: 'الصورة دي مش من صور فورم Eduneers Team.' };
    }

    var file = DriveApp.getFileById(fileId);
    var mime = file.getMimeType() || '';
    if (mime.indexOf('image/') !== 0) {
      return { ok: false, error: 'bad_photo',
        message: 'الملف المرفوع مش صورة.' };
    }
    var blob = null;
    try { blob = file.getThumbnail(); } catch (e) { blob = null; }
    if (!blob) {
      if (file.getSize() > 1500000) {
        return { ok: false, error: 'photo_too_large',
          message: 'الصورة كبيرة أوي للعرض المصغر.' };
      }
      blob = file.getBlob();
    }
    var dataUri = 'data:' + (blob.getContentType() || mime) + ';base64,' +
      Utilities.base64Encode(blob.getBytes());
    if (dataUri.length < 95000) {
      try { cache.put('teamphoto_' + fileId, dataUri, 21600); } catch (e) {}
    }
    return { ok: true, dataUri: dataUri };
  } catch (e) {
    var account = dashBackendAccount_();
    return { ok: false, error: 'photo_access',
      message: 'مش قادر أوصل لملف الصورة من حساب الـBackend' +
        (account ? ' (' + account + ')' : '') +
        '. اتأكد إن مجلد صور الفورم مشارك مع الحساب ده.' };
  }
}

function dashValidateTeam_(body) {
  var v = { row: Number(body.row) || 0 };
  DASH_TEAM_FIELDS.forEach(function (f) {
    if (f !== 'timestamp') v[f] = String(body[f] == null ? '' : body[f]).trim();
  });
  v.group = v.group.toUpperCase();
  if (!v.name) return { error: 'اسم المتقدم مطلوب.' };
  if (v.group && !/^[A-Z]$/.test(v.group)) {
    return { error: 'الجروب السابق حرف واحد من A لحد Z، أو سيبه فاضي.' };
  }
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) {
    return { error: 'الإيميل مش شكله إيميل صحيح.' };
  }
  if (v.phone && v.phone.replace(/\D/g, '').length < 7) {
    return { error: 'رقم الموبايل قصير أوي، راجعه.' };
  }
  if (v.photo && !/^https?:\/\//.test(v.photo)) {
    return { error: 'لينك الصورة لازم يبدأ بـ http.' };
  }
  return v;
}

function actionDashTeamSave_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var v = dashValidateTeam_(body);
  if (v.error) return { ok: false, error: 'invalid', message: v.error };
  try {
    var sheet = openTeamSheet_();
    var before = null;
    if (v.row > 1) {
      before = dashTeamPeople_(sheet).filter(function (p) {
        return p.row === v.row;
      })[0] || null;
      if (!before) {
        return { ok: false, error: 'not_found',
          message: 'المتقدم ده مش موجود في الشيت دلوقتي. حدّث الصفحة وحاول تاني.' };
      }
    }
    var values = DASH_TEAM_FIELDS.map(function (f) {
      if (f === 'timestamp') return before ? before.timestamp : new Date();
      return v[f];
    });
    var row = before ? v.row : sheet.getDataRange().getValues().length + 1;
    sheet.getRange(row, 1, 1, DASH_TEAM_FIELDS.length).setValues([values]);
    var check = dashTeamPeople_(sheet).filter(function (p) {
      return p.row === row;
    })[0];
    if (!check || check.name !== v.name) {
      return { ok: false, error: 'verify_failed',
        message: 'حفظ المتقدم ما اتأكدش من الشيت. افتح الشيت واتأكد بنفسك.' };
    }
    var changed = [];
    if (before) {
      Object.keys(DASH_TEAM_LABELS).forEach(function (f) {
        if (String(before[f] || '') !== String(v[f] || '')) {
          changed.push(f === 'phone'
            ? 'الموبايل ' + dashMaskPhone_(before.phone) + ' ← ' + dashMaskPhone_(v.phone)
            : DASH_TEAM_LABELS[f]);
        }
      });
    }
    audit_(actor.email, 'dashTeamSave', v.name,
      before ? 'تعديل متقدم Eduneers Team' +
          (changed.length ? ' — اتغيّر: ' + changed.join('، ') : ' — من غير تغيير')
        : 'إضافة متقدم Eduneers Team' + (v.group ? ' من Group ' + v.group : ''));
    return dashTeamPayload_(sheet);
  } catch (e) {
    return dashTeamError_(e);
  }
}

function actionDashTeamDelete_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var row = Number(body.row) || 0;
  var confirmName = String(body.confirmName || '').trim();
  try {
    var sheet = openTeamSheet_();
    var person = dashTeamPeople_(sheet).filter(function (p) {
      return p.row === row;
    })[0] || null;
    if (!person) {
      return { ok: false, error: 'not_found',
        message: 'المتقدم ده مش موجود في الشيت دلوقتي. حدّث الصفحة وحاول تاني.' };
    }
    if (confirmName !== person.name) {
      return { ok: false, error: 'confirm_mismatch',
        message: 'للحذف اكتب اسم المتقدم بالظبط زي ما هو في الشيت.' };
    }
    var countBefore = dashTeamPeople_(sheet).length;
    sheet.deleteRow(row);
    if (dashTeamPeople_(sheet).length !== countBefore - 1) {
      return { ok: false, error: 'verify_failed',
        message: 'حذف المتقدم ما اتأكدش من الشيت. افتح الشيت واتأكد بنفسك.' };
    }
    audit_(actor.email, 'dashTeamDelete', person.name,
      'حذف متقدم Eduneers Team' + (person.group ? ' من Group ' + person.group : ''));
    return dashTeamPayload_(sheet);
  } catch (e) {
    return dashTeamError_(e);
  }
}

/* ربط شيتات التابات اللي لسه ما وصلتش: حفظ اللينك بس، من غير ادعاء تفعيل. */
function actionDashSetLink_(actor, body) {
  if (!isOwner_(actor)) return dashDeny_();
  var kind = String(body.kind || '').trim();
  var letter = String(body.letter || '').trim().toUpperCase();
  var url = String(body.url || '').trim();
  if (kind !== 'trainee' && kind !== 'staff') {
    return { ok: false, error: 'invalid', message: 'نوع الربط غير معروف.' };
  }
  if (kind === 'trainee' && GROUP_LETTERS.indexOf(letter) === -1) {
    return { ok: false, error: 'invalid', message: 'اختار جروب من A لحد Z.' };
  }
  if (url && extractSheetId_(url) === null) {
    return { ok: false, error: 'invalid', message: 'الصق رابط Google Sheets كامل، أو سيبه فاضي لفك الربط.' };
  }
  var key = kind === 'trainee' ? 'dashboardTraineeSheet' + letter : 'dashboardStaffSheet';
  setSetting_(actor, key, url);
  audit_(actor.email, 'dashSetLink',
    kind === 'trainee' ? 'شيت متدربين Group ' + letter : 'شيت الكوردينتور والكوادر',
    url ? 'اتربط لينك شيت (التفعيل يستنى شكل الأعمدة)' : 'اتفك ربط الشيت');
  return { ok: true, links: dashLinks_() };
}
