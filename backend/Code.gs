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
var GROUPS_HEADERS = ['letter', 'sheetUrl', 'sheetId', 'status', 'updatedBy', 'updatedAt', 'syncUrl'];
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
  applyDropdowns_(ss);

  var groups = readRows_('Groups');
  var existing = {};
  groups.forEach(function (g) { existing[g.letter] = true; });
  GROUP_LETTERS.forEach(function (letter) {
    if (!existing[letter]) {
      appendRow_('Groups', [letter, '', '', 'empty', '', '', '']);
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

    var writeActions = ['login', 'logout', 'addUser', 'updateUser', 'setGroupSheet'];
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
    syncUrl: g.syncUrl || '',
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
    group: group ? publicGroup_(group) : null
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
  writeRow_('Groups', group._row, [letter, sheetUrl, sheetId, status, actor.email, now, syncUrl]);
  audit_(actor.email, 'setGroupSheet', 'Group ' + letter, sheetUrl || '(تم مسح الرابط)');
  return { ok: true, group: publicGroup_(findGroup_(letter)) };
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

function audit_(actorEmail, action, target, details) {
  appendRow_('Audit', [new Date().toISOString(), actorEmail, action, target, details]);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
