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

    var writeActions = ['login', 'logout', 'addUser', 'updateUser', 'setGroupSheet', 'setGroupRound', 'setStudentFile', 'deleteStudentFile'];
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
      case 'bulkSet': result = actionBulkSet_(actor, body); break;
      case 'bulkSetValues': result = actionBulkSetValues_(actor, body); break;
      case 'postAnnouncement': result = actionPostAnnouncement_(actor, body); break;
      case 'listAnnouncements': result = actionListAnnouncements_(); break;
      case 'listStudentFiles': result = actionListStudentFiles_(actor, body); break;
      case 'setStudentFile': result = actionSetStudentFile_(actor, body); break;
      case 'deleteStudentFile': result = actionDeleteStudentFile_(actor, body); break;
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
  if (!(task >= 1 && task <= 17)) return { ok: false, error: 'invalid', message: 'اختار التاسك.' };
  if (!(component in BULK_COMPONENTS)) return { ok: false, error: 'invalid', message: 'اختار نوع الدرجة.' };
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
    var code = String(codes[i][0] || '').trim().toUpperCase();
    if (!/^[A-Z]\d+EDUR\d+$/.test(code)) continue;
    if (!(code in values)) continue;
    var raw = values[code];
    var cell = sh.getRange(col + (i + 3 + BULK_COMPONENTS[component]));
    if (raw === '' || raw === null) { cell.clearContent(); count++; continue; }
    var value = Number(raw);
    if (isNaN(value) || value < 0) return { ok: false, error: 'invalid', message: 'قيمة غلط عند ' + code };
    if (component === 'main' && value > 70) return { ok: false, error: 'invalid', message: 'درجة التاسك من 70 عند ' + code };
    if (component === 'attendance' && value > 15) return { ok: false, error: 'invalid', message: 'الحضور من 15 عند ' + code };
    if ((component === 'feedback' || component === 'attitude') && value > 5) {
      return { ok: false, error: 'invalid', message: 'الدرجة دي من 5 عند ' + code };
    }
    cell.setValue(value);
    count++;
  }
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
  var present = body.present !== false;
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

function audit_(actorEmail, action, target, details) {
  appendRow_('Audit', [new Date().toISOString(), actorEmail, action, target, details]);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
