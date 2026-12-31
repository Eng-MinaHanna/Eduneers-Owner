/* ترحيل جلسة قديمة للمفتاح المشترك */
try {
  const olds = ['eduneers_grades_session','eduneers_attendance_session','eduneers_session_token'];
  if (!localStorage.getItem('eduneers_shared_session')) {
    for (const k of olds) {
      const v = localStorage.getItem(k);
      if (v) { localStorage.setItem('eduneers_shared_session', v); break; }
    }
  }
  // مسح المفاتيح القديمة دايماً عشان ما ترجّعش جلسة بعد تسجيل الخروج
  for (const k of olds) localStorage.removeItem(k);
} catch (e) {}
/* eduneers_session_migrate */
/* ثيم موحّد + روابط على نفس الاستضافة (audit 2026-12-28):
   على Vercel الروابط تفضل Vercel (جلسة منفصلة لكل دومين)، وعلى GitHub
   تفضل GitHub (جلسة مشتركة نفس الـorigin). نفس التاب دايماً. */
(function () {
  try {
    /* Host-aware sibling links (2026-12-30): the HTML carries the GitHub
       URLs; on a Vercel host every sibling link is rewritten to its Vercel
       twin, so a page never shows links to the other host. Ordered pairs:
       subpaths (platform/react) must match before their parent repo. */
    if (/\.vercel\.app$/.test(location.hostname)) {
      var pairs = [
        ['eng-minahanna.github.io/Eduneers-Dashboard/platform/', 'eduneers-platform-mina-hannas-projects.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Dashboard/react/', 'eduneers-dashboard-react.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Dashboard/', 'eduneers-dashboard.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Owner/', 'eduneers-owner.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Grades/', 'eduneers-grades.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Attendance/', 'eduneers-attendance.vercel.app/'],
        ['eng-minahanna.github.io/Eduneers-Tools/', 'eduneers-tools.vercel.app/'],
        ['eng-minahanna.github.io/Team-Manager-Responsibilities/', 'team-manager-responsibilities.vercel.app/']
      ];
      document.querySelectorAll('a[href*="eng-minahanna.github.io/"]').forEach(function (a) {
        for (var i = 0; i < pairs.length; i++) {
          if (a.href.indexOf(pairs[i][0]) !== -1) { a.href = a.href.replace(pairs[i][0], pairs[i][1]); break; }
        }
      });
    }
  } catch (e) {}
})();
function eduneersTheme() {
  try {
    return localStorage.getItem('eduneers_theme') ||
      localStorage.getItem('eduneers_owner_theme') ||
      localStorage.getItem('gk-theme') || null;
  } catch (e) { return null; }
}
function applySharedTheme(theme, save) {
  var dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
  if (document.body) {
    document.body.classList.toggle('dark', dark);
    document.body.classList.toggle('dark-mode', dark);
  }
  var btn = document.getElementById('themeBtn');
  if (btn) btn.textContent = dark ? '☀' : '☾';
  if (save) {
    try {
      localStorage.setItem('eduneers_theme', dark ? 'dark' : 'light');
      localStorage.setItem('eduneers_owner_theme', dark ? 'dark' : 'light');
      localStorage.setItem('gk-theme', dark ? 'dark' : 'light');
    } catch (e) {}
  }
}
function toggleSharedTheme() {
  applySharedTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
}

/* روابط المنظومة في القائمة الجانبية حسب الدور (2026-12-30):
   قسم واحد host-aware (GitHub على GitHub وVercel على Vercel، من غير
   روابط للاستضافة التانية). الحضور/الدرجات/المالك في أقسامهم فوق
   بنفس التقييد بالدور؛ القسم ده للإدارة بس (منصة/داشبورد/أدوات/
   Team Manager). قبل معرفة الدور مخفي، ونفس التاب دايماً. */
function applySidebarRole(role) {
  var admin = ['Owner', 'CO-Founder', 'Team Manager', 'Cadre Manager'].indexOf(role) !== -1;
  var section = document.getElementById('sideSystemSection');
  if (section) {
    section.hidden = !admin;
    section.querySelectorAll('[data-sibling-link]').forEach(function (a) {
      a.hidden = !admin;
      try { a.classList.toggle('side-current', new URL(a.href).hostname === location.hostname); } catch (e) {}
    });
  }
  var sideAdmin = document.getElementById('sideAdminSection');
  if (sideAdmin) sideAdmin.hidden = !admin;
  var sideGrades = document.getElementById('sideGradesSection');
  if (sideGrades) sideGrades.hidden = !(admin || role === 'Coordinator');
  if (role) {
    var sideAttendance = document.getElementById('sideAttendanceSection');
    if (sideAttendance) sideAttendance.hidden = !(admin || role === 'Coordinator' || role === 'Cadre');
  }
}

/* eduneers_sso_click_handoff + central logout/redirect helpers (2026-12-28).
   Cross-site Vercel links get #sso=<session> appended at click time only —
   the token is never written into the DOM href. Same tab always. */
(function () {
  var SIBLINGS = {
    'eduneers-grades.vercel.app': 1, 'eduneers-attendance.vercel.app': 1,
    'eduneers-owner.vercel.app': 1, 'eduneers-dashboard.vercel.app': 1,
    'eduneers-dashboard-react.vercel.app': 1, 'eduneers-tools.vercel.app': 1,
    'team-manager-responsibilities.vercel.app': 1,
    'eduneers-platform-mina-hannas-projects.vercel.app': 1
  };
  function centralBase() {
    return (location.hostname === 'eduneers-grades.vercel.app'
      ? location.origin : 'https://eduneers-grades.vercel.app') + '/sso.html';
  }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var url;
    try { url = new URL(a.href); } catch (err) { return; }
    if (!SIBLINGS[url.hostname] || url.hostname === location.hostname) return;
    var tok = null;
    try { tok = localStorage.getItem('eduneers_shared_session'); } catch (err) {}
    if (!tok) return;
    e.preventDefault();
    var h = url.hash ? url.hash.slice(1) : '';
    h = h.split('&').filter(function (p) { return p && p.indexOf('sso=') !== 0; }).join('&');
    url.hash = (h ? h + '&' : '') + 'sso=' + encodeURIComponent(tok);
    location.href = url.href;
  }, true);
  window.__eduneersSsoRedirectOnce = function () {
    if (window.__eduneersLoggingOut) return false;
    if (!/\.vercel\.app$/.test(location.hostname)) return false;
    if (/[?&]sso_tried=1(&|$)/.test(location.search)) return false;
    try {
      if (sessionStorage.getItem('eduneers_sso_tried')) return false;
      sessionStorage.setItem('eduneers_sso_tried', '1');
    } catch (e) {}
    var ret = new URL(location.href);
    ret.hash = '';
    ret.searchParams.set('sso_tried', '1');
    location.replace(centralBase() + '?return=' + encodeURIComponent(ret.href));
    return true;
  };
  window.__eduneersCentralLogout = function () {
    if (!/\.vercel\.app$/.test(location.hostname)) return false;
    var ret = location.origin + location.pathname + '?sso_tried=1';
    location.href = centralBase() + '?logout=1&return=' + encodeURIComponent(ret);
    return true;
  };
})();
/* /eduneers_sso_click_handoff */


/* شريط تحميل حقيقي بالحالة لحد ما يظهر تم */
let loadRaf = null, loadPct = 0, loadLast = 0, loadActive = 0, loadGen = 0, loadFailText = null;
function loadFill(p) {
  const f = document.getElementById('loadBarFill');
  if (f) f.style.transform = 'scaleX(' + (p / 100) + ')';
}
function loadStart(text) {
  const bar = document.getElementById('loadBar');
  if (!bar) return;
  loadActive++; loadGen++;
  bar.hidden = false;
  bar.classList.remove('done', 'fail');
  document.getElementById('loadBarText').textContent = '⏳ ' + text;
  loadPct = 8;
  loadFill(loadPct);
  cancelAnimationFrame(loadRaf);
  loadLast = performance.now();
  // requestAnimationFrame-synced (runs at the display refresh rate, e.g.
  // 120Hz where available; no interval, no fps cap). Time-based easing so
  // the speed is identical at 60Hz and 120Hz. Transform only, no layout.
  const step = (now) => {
    const dt = Math.min(100, now - loadLast);
    loadLast = now;
    loadPct = Math.min(90, loadPct + (92 - loadPct) * (1 - Math.pow(0.92, dt / 220)));
    loadFill(loadPct);
    if (loadPct < 90) loadRaf = requestAnimationFrame(step);
  };
  loadRaf = requestAnimationFrame(step);
}
function loadDone(text) {
  const bar = document.getElementById('loadBar');
  if (!bar) return;
  loadActive = Math.max(0, loadActive - 1);
  if (loadActive > 0) return; // لسه في طلبات شغالة، ما نظهرش تم بدري
  if (loadFailText) { const f = loadFailText; loadFailText = null; loadActive = 1; loadFail(f); return; }
  cancelAnimationFrame(loadRaf);
  bar.classList.add('done');
  loadFill(100);
  document.getElementById('loadBarText').textContent = '✅ تم — ' + text;
  const gen = loadGen;
  setTimeout(() => { if (gen === loadGen && loadActive === 0) bar.hidden = true; }, 1800);
}
function loadFail(text) {
  const bar = document.getElementById('loadBar');
  if (!bar) return;
  loadActive = Math.max(0, loadActive - 1);
  if (loadActive > 0) { loadFailText = text; return; }
  cancelAnimationFrame(loadRaf);
  bar.classList.add('fail');
  loadFill(100);
  document.getElementById('loadBarText').textContent = '❗ ' + text;
  const gen = loadGen;
  setTimeout(() => { if (gen === loadGen && loadActive === 0) bar.hidden = true; }, 3500);
}
const LOAD_LABELS = {
  login: 'تسجيل الدخول', me: 'التأكد من حسابك', listUsers: 'تحميل المستخدمين',
  listGroups: 'تحميل الجروبات', myGroup: 'تحميل جروبك', addUser: 'إضافة المستخدم',
  updateUser: 'تعديل المستخدم', setGroupSheet: 'ربط شيت الجروب', setGroupRound: 'تحديد الراوند',
  listStudentFiles: 'تحميل روابط الطلاب', setStudentFile: 'ربط ملف الطالب',
  deleteStudentFile: 'حذف رابط الطالب', setOnlineTasks: 'تحديد المحاضرات الأونلاين',
  setCancelledTasks: 'إلغاء التاسكات', listAudit: 'تحميل سجل التعديلات',
  listNotifications: 'تحميل الإشعارات', markNotificationsRead: 'تأكيد الإشعارات',
  markAttendance: 'تسجيل الحضور والـAttitude', bulkSet: 'تطبيق الدرجة على الكل',
  bulkSetValues: 'حفظ درجات كل الطلاب', postAnnouncement: 'نشر الإعلان',
  listAnnouncements: 'تحميل الإعلانات', logout: 'تسجيل الخروج',
};
async function api(action, payload = {}, opts = {}) {
  const label = LOAD_LABELS[action] || action;
  if (!opts.silent) loadStart(label + '…');
  try {
    const out = await apiRaw(action, payload);
    if (!opts.silent) loadDone(label);
    return out;
  } catch (e) {
    if (!opts.silent) loadFail(label + ': ' + e.message);
    throw e;
  }
}

"use strict";
/* داشبورد المالك — Eduneers
   الهوية: Google ID token يتبعت مع كل طلب، والـBackend يتحقق منه عند جوجل
   ويطبّق الصلاحيات في السيرفر. الواجهة هنا للعرض والحماية الإرشادية بس. */

const CFG = window.EDUNEERS_OWNER_CONFIG || {};
const ROLES = ["Owner", "CO-Founder", "Team Manager", "Cadre Manager", "Coordinator", "Cadre"];
const ADMIN_ROLES = ["Owner", "CO-Founder", "Team Manager", "Cadre Manager"];
const WRITE_ROLES = ["Owner", "CO-Founder", "Team Manager"]; // Cadre Manager متابعة بس
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const BACKEND_KEY = "eduneers_backend_url";
const THEME_KEY = "eduneers_owner_theme";
const SESSION_KEY = "eduneers_shared_session";
const IDTOKEN_KEY = "eduneers_id_token_fallback";
const CACHE_KEY = "eduneers_dashboard_cache";

const $ = (id) => document.getElementById(id);
const state = { idToken: null, sessionToken: null, me: null, users: [], groups: [], onlineTasks: [], cancelledTasks: [] };

/* الجلسة بتفضل محفوظة في المتصفح لحد تسجيل الخروج اليدوي.
   الـID token بتاع جوجل بينتهي بعد ساعة، فهو للبداية بس؛ اللي بيكمل
   بعد كده توكن جلسة من الـBackend. الـfallback بيشتغل بس لو الـBackend
   لسه نسخة قديمة ما تعرفش الجلسات. */
function saveSession(token) {
  state.sessionToken = token || null;
  if (token) { if (localStorage.getItem(SESSION_KEY) !== token) localStorage.setItem(SESSION_KEY, token); }
  else localStorage.removeItem(SESSION_KEY);
}
function saveIdTokenFallback(token) {
  if (token) localStorage.setItem(IDTOKEN_KEY, token);
  else localStorage.removeItem(IDTOKEN_KEY);
}
function clearStoredAuth() {
  saveSession(null);
  saveIdTokenFallback(null);
  state.idToken = null;
}
function idTokenAlive(token) {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.exp && payload.exp * 1000 > Date.now() + 30000;
  } catch (e) { return false; }
}

/* نسخة محلية من آخر بيانات معروفة، عشان تحديث الصفحة يدخّلك على طول
   من غير شاشة دخول، والتحقق من السيرفر يحصل في الخلفية. لو الحساب
   اتشال أو اتوقف، السيرفر هيقول وساعتها بس نخرّجك. */
function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(
      { me: state.me, users: state.users, groups: state.groups }));
  } catch (e) { /* التخزين مليان أو مقفول: الداشبورد تشتغل من غير كاش */ }
}
function readCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); }
  catch (e) { return null; }
}
function clearCache() { localStorage.removeItem(CACHE_KEY); }
const canWrite = () => state.me && WRITE_ROLES.includes(state.me.role);

/* ---------- الثيم ---------- */
applySharedTheme(eduneersTheme() || "dark", false);
$("themeBtn").addEventListener("click", toggleSharedTheme);

/* ---------- رابط الـBackend ---------- */
function backendUrl() {
  // رابط config.js هو المرجع الموحّد للمواقع التلاتة؛ أي رابط محفوظ مختلف
  // من نشر قديم بيتمسح عشان الجلسة المشتركة ما تترفضش عند Backend تاني.
  const saved = (localStorage.getItem(BACKEND_KEY) || "").trim();
  if (saved && saved !== CFG.backendUrl) localStorage.removeItem(BACKEND_KEY);
  return (CFG.backendUrl || "").trim();
}
function show(view) {
  ["setupView", "loginView", "deniedView", "appView"].forEach((v) => { $(v).hidden = v !== view; });
  $("mainTabs").hidden = view !== "appView";
  // أقسام القائمة الجانبية + روابط المنظومة حسب الدور (الكادر/الكوردينتور/الإدارة)
  applySidebarRole(state.me ? state.me.role : null);
}
function openSetup(userTap) {
  $("backendUrlInput").value = backendUrl();
  $("setupError").hidden = true;
  show("setupView");
  // Back closes setup first; on first load (no backend) it is the initial
  // state, so replace instead of push and back still exits normally.
  if (userTap) __backPush(__backTab, 'setup'); else __backReplace(__backTab, 'setup');
}
$("settingsBtn").addEventListener("click", () => openSetup(true));
$("setupBackBtn").addEventListener("click", () => {
  const cur = history.state;
  if (cur && cur.eduneersBack && cur.overlay === 'setup') history.back();
  else show(state.me ? "appView" : "loginView");
});
$("saveBackendBtn").addEventListener("click", () => {
  const url = $("backendUrlInput").value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    $("setupError").textContent = "الرابط مش شكله رابط Web App. لازم ينتهي بـ /exec ويبدأ بـ https://script.google.com/macros/s/";
    $("setupError").hidden = false;
    return;
  }
  if (url !== (CFG.backendUrl || "").trim()) {
    $("setupError").textContent = "الرابط موحّد من إعدادات المنظومة ومش بيتغيّر من هنا.";
    $("setupError").hidden = false;
    return;
  }
  localStorage.removeItem(BACKEND_KEY); // الرابط موحّد من config.js
  __backReplace(__backTab, null); // leaving setup consumes its history entry
  if ((state.sessionToken || state.idToken) && state.me) { show("appView"); loadAll(); }
  else restoreOrLogin();
});

/* ---------- الاتصال بالـBackend ---------- */
async function apiRaw(action, payload = {}) {
  const url = backendUrl();
  if (!url) throw new Error("رابط الـBackend مش مضبوط. افتح ⚙️ والصقه.");
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      // text/plain عشان نتفادى CORS preflight مع Apps Script
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action, idToken: state.idToken, sessionToken: state.sessionToken, ...payload,
      }),
    });
  } catch (e) {
    throw new Error("مش قادر أوصل للـBackend. اتأكد من الرابط ومن النت.");
  }
  let data;
  try { data = await res.json(); }
  catch (e) { throw new Error("رد الـBackend مش مفهوم. اتأكد إن النشر Web App وAccess: Anyone."); }
  if (!data.ok) {
    const err = new Error(data.message || "حصل خطأ.");
    err.code = data.error;
    throw err;
  }
  return data;
}

function setLoading(on) { $("loading").hidden = !on; }
function showError(msg) {
  $("appError").textContent = msg;
  $("appError").hidden = !msg;
  if (msg) $("appOk").hidden = true;
}
function showOk(msg) {
  $("appOk").textContent = msg;
  $("appOk").hidden = !msg;
  if (msg) $("appError").hidden = true;
  setTimeout(() => { $("appOk").hidden = true; }, 4000);
}

/* ---------- تسجيل الدخول ---------- */
function showLogin() {
  show("loginView");
  initGoogleButton();
}
let gisReady = false;
function initGoogleButton() {
  if (!window.google || !google.accounts || !google.accounts.id) {
    setTimeout(initGoogleButton, 300);
    return;
  }
  if (!gisReady) {
    google.accounts.id.initialize({
      client_id: CFG.googleClientId,
      callback: onCredential,
      auto_select: false,
    });
    gisReady = true;
  }
  $("googleBtn").innerHTML = "";
  google.accounts.id.renderButton($("googleBtn"), {
    theme: "filled_blue", size: "large", text: "signin_with", locale: "ar", width: 300,
  });
}

function handleMe(data, opts = {}) {
  state.me = data.user;
  if (Array.isArray(data.onlineTasks)) state.onlineTasks = data.onlineTasks;
  if (Array.isArray(data.cancelledTasks)) state.cancelledTasks = data.cancelledTasks;
  $("loginStatus").hidden = true;
  saveCache();
  if (!ADMIN_ROLES.includes(state.me.role)) {
    $("deniedText").textContent =
      `حسابك (${state.me.email}) دوره ${state.me.role}` +
      (state.me.group ? ` في Group ${state.me.group}` : "") +
      "، والداشبورد دي لأدوار الإدارة بس: Owner وCO-Founder وTeam Manager وCadre Manager.";
    show("deniedView");
    return;
  }
  enterApp(opts);
}

async function onCredential(response) {
  state.idToken = response.credential;
  $("loginError").hidden = true;
  $("loginStatus").textContent = "جاري التحقق من حسابك ودورك…";
  $("loginStatus").hidden = false;
  try {
    // بدّل Google token بجلسة دائمة من الـBackend، عشان ما تخرجش مع كل تحديث.
    try {
      const data = await api("login");
      saveSession(data.sessionToken);
      try { sessionStorage.removeItem("eduneers_sso_tried"); } catch (e) {}
      saveIdTokenFallback(null);
      state.idToken = null;
      handleMe(data);
      return;
    } catch (e) {
      if (e.code !== "unknown_action") throw e;
      // Backend قديم لسه ما اتحدّثش: خزّن الـID token لحد ما ينتهي كحل مؤقت.
      saveIdTokenFallback(state.idToken);
    }
    handleMe(await api("me"));
  } catch (e) {
    $("loginStatus").hidden = true;
    $("loginError").textContent = e.message;
    $("loginError").hidden = false;
    clearStoredAuth();
  }
}

/* عند فتح الصفحة أو تحديثها: ادخل فوراً من النسخة المحلية من غير ما
   تعدي على شاشة الدخول، واتحقق من السيرفر في الخلفية. الخروج القسري
   بيحصل بس لو السيرفر قال الحساب اتشال أو اتوقف أو الجلسة اتلغت. */
const ACCOUNT_PROBLEM = "يوجد مشكلة في حسابك، برجاء الرجوع إلى المالك.";
function forceOut(message) {
  clearStoredAuth();
  clearCache();
  for (const k of ["eduneers_attendance_cache", "eduneers_grades_cache", "gk-auth"])
    try { localStorage.removeItem(k); } catch (e) {}
  state.me = null;
  state.users = [];
  state.groups = [];
  $("logoutBtn").hidden = true;
  $("userBadge").hidden = true;
  showLogin();
  $("loginStatus").hidden = true;
  $("loginError").textContent = message || ACCOUNT_PROBLEM;
  $("loginError").hidden = false;
  if (window.__eduneersSsoRedirectOnce) window.__eduneersSsoRedirectOnce();
}
const isAccountGone = (e) =>
  ["unauthorized", "not_registered", "disabled"].includes(e.code);

async function restoreOrLogin() {
  const session = localStorage.getItem(SESSION_KEY);
  const fallback = localStorage.getItem(IDTOKEN_KEY);
  if (!session && !(fallback && idTokenAlive(fallback))) {
    clearStoredAuth();
    clearCache();
    showLogin();
    return;
  }
  if (session) saveSession(session);
  else state.idToken = fallback;

  const cache = readCache();
  const instant = !!(cache && cache.me);
  if (instant) {
    // دخول فوري بالبيانات المحلية، من غير أي شاشة وسيطة.
    state.users = cache.users || [];
    state.groups = cache.groups || [];
    handleMe({ user: cache.me }, { skipLoad: true });
    if (ADMIN_ROLES.includes(state.me.role)) { renderUsers(); renderGroups(); renderMonitor(); }
  } else {
    show("loginView");
    initGoogleButton();
    $("loginError").hidden = true;
    $("loginStatus").textContent = "جاري التحقق من حسابك…";
    $("loginStatus").hidden = false;
  }

  // التحقق الحقيقي في الخلفية
  try {
    if (!session) {
      // جلسة مؤقتة قديمة: رقّيها لجلسة دائمة لو الـBackend اتحدّث.
      try {
        const data = await api("login", {}, { silent: true });
        saveSession(data.sessionToken);
        saveIdTokenFallback(null);
        state.idToken = null;
        handleMe(data);
        return;
      } catch (e) {
        if (e.code !== "unknown_action") throw e;
      }
    }
    handleMe(await api("me", {}, { silent: true }));
  } catch (e) {
    if (isAccountGone(e)) { forceOut(ACCOUNT_PROBLEM); return; }
    // مشكلة شبكة أو سيرفر: ما نخرّجكش، خليك جوه بالبيانات المحلية.
    if (instant && ADMIN_ROLES.includes(state.me.role)) {
      showError("مش قادر أتحقق من السيرفر دلوقتي، دي آخر بيانات محفوظة عندك. " + e.message);
    } else {
      $("loginStatus").hidden = true;
      $("loginError").textContent = e.message;
      $("loginError").hidden = false;
    }
  }
}

async function logout() {
  window.__eduneersLoggingOut = true;
  // إلغاء الجلسة في السيرفر الأول، وبعدين مسحها من المتصفح.
  try { if (state.sessionToken) await api("logout"); } catch (e) { /* امسح محلياً على أي حال */ }
  clearStoredAuth();
  clearCache();
  for (const k of ["eduneers_attendance_cache", "eduneers_grades_cache", "gk-auth"])
    try { localStorage.removeItem(k); } catch (e) {}
  state.me = null;
  state.users = [];
  state.groups = [];
  $("logoutBtn").hidden = true;
  $("userBadge").hidden = true;
  if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  showLogin();
  if (window.__eduneersCentralLogout) window.__eduneersCentralLogout();
}
$("logoutBtn").addEventListener("click", logout);
$("deniedLogoutBtn").addEventListener("click", logout);

function enterApp(opts = {}) {
  $("userBadge").textContent =
    `${state.me.name} — ${state.me.role}` + (canWrite() ? "" : " (متابعة بس)");
  $("userBadge").hidden = false;
  $("logoutBtn").hidden = false;
  // الـCadre Manager يشوف ويتابع بس: مفيش إضافة ولا تعديل.
  $("toggleAddUser").hidden = !canWrite();
  // التابات حسب الدور فوراً عند الدخول، مش مستنية تحميل البيانات:
  // نفس النتيجة على GitHub وVercel لنفس الحساب والدور.
  $("tabAudit").hidden = state.me.role !== "Owner";
  applySidebarRole(state.me.role);
  /* آخر تاب محفوظ يرجع فوراً؛ السجل للمالك بس، وغيره يرجع للمتابعة */
  try {
    const savedTab = localStorage.getItem('eduneers_owner_tab');
    if (savedTab && ['monitor', 'users', 'groups', 'audit'].includes(savedTab))
      setTab(savedTab === 'audit' && state.me.role !== 'Owner' ? 'monitor' : savedTab, { restore: true });
    else if (__backTab === 'audit' && state.me.role !== 'Owner') setTab('monitor', { restore: true });
  } catch (e) {}
  if (!canWrite()) $("addUserForm").hidden = true;
  show("appView");
  buildAddFormOptions();
  if (!opts.skipLoad) loadAll();
}

/* ---------- تحميل البيانات ---------- */
async function loadAll(userTap) {
  if (userTap === true) loadStart("تحديث البيانات…");
  if (userTap === true) setLoading(true);
  showError("");
  try {
    // كل قائمة لوحدها: فشل واحدة ما يمسحش التانية ولا يخلي الشاشة فاضية.
    const [usersRes, groupsRes] = await Promise.allSettled([
      api("listUsers", {}, { silent: true }), api("listGroups", {}, { silent: true })]);
    const failures = [];
    if (usersRes.status === "fulfilled") state.users = usersRes.value.users;
    else failures.push("المستخدمين: " + usersRes.reason.message);
    if (groupsRes.status === "fulfilled") state.groups = groupsRes.value.groups;
    else failures.push("الجروبات: " + groupsRes.reason.message);
    const gone = [usersRes, groupsRes].find((r) =>
      r.status === "rejected" && isAccountGone(r.reason));
    if (gone) { forceOut(ACCOUNT_PROBLEM); return; }
    if (failures.length === 2) throw new Error(failures.join(" · "));
    if (userTap === true) loadDone("تحديث البيانات");
    saveCache();
    renderUsers();
    renderGroups();
    /* المتابعة هي التاب الافتراضي/المحفوظ وبتترسم قبل ما البيانات توصل،
       فلازم تترسم تاني هنا وإلا تفضل فاضية/قديمة لحد ما تدوسها من جديد. */
    renderMonitor();
    if (failures.length) showError("جزء من البيانات ما وصلش — " + failures.join(" · ") + " (المعروض آخر نسخة محفوظة للجزء ده)");
  } catch (e) {
    if (userTap === true) loadFail("تحديث البيانات: " + e.message);
    if (isAccountGone(e)) { forceOut(ACCOUNT_PROBLEM); return; }
    showError(e.message);
  } finally {
    if (userTap === true) setLoading(false);
  }
}
$("refreshBtn").addEventListener("click", () => loadAll(true));

/* ---------- تبويبات ---------- */
/* Android/browser back button: undo the last in-site tap instead of
   leaving the site. Tab changes and the sidebar/setup push a history
   entry; back closes the overlay first, then returns to the previous tab.
   The first entry is seeded with replaceState (and the restored tab
   replaces it), so back at the initial state exits normally — no trap.
   Auth/session/backend are untouched. */
let __backTab = 'monitor';
let __backApplying = false;
function __backState(tab, overlay) { return { eduneersBack: 1, tab: tab, overlay: overlay || null }; }
function __backPush(tab, overlay) {
  try {
    const cur = history.state;
    if (cur && cur.eduneersBack && cur.tab === tab && (cur.overlay || null) === (overlay || null)) return;
    history.pushState(__backState(tab, overlay), '', location.href);
  } catch (e) {}
}
function __backReplace(tab, overlay) {
  try { history.replaceState(__backState(tab, overlay), '', location.href); } catch (e) {}
}
function __backTabChange(which, opts) {
  const prev = __backTab;
  __backTab = which;
  if (__backApplying || (opts && opts.fromHistory)) return;
  if (opts && opts.restore) { __backReplace(which, null); return; }
  const cur = history.state;
  const overlayOpen = !!(cur && cur.eduneersBack && cur.overlay);
  if (which !== prev && !overlayOpen) __backPush(which, null);
  else if (overlayOpen) __backReplace(which, null); // choosing from an overlay consumes its entry
}
function __backShowSidebar(open) {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebarOverlay');
  if (sb) sb.hidden = !open;
  if (ov) ov.hidden = !open;
}
function __backOpenSidebar() {
  const sb = document.getElementById('sidebar');
  if (!sb || !sb.hidden) return;
  __backShowSidebar(true);
  __backPush(__backTab, 'sidebar');
}
function __backCloseSidebar() {
  const cur = history.state;
  if (cur && cur.eduneersBack && cur.overlay === 'sidebar') history.back();
  else __backShowSidebar(false);
}
window.addEventListener('popstate', (e) => {
  const s = e.state;
  __backApplying = true;
  try {
    if (s && s.eduneersBack) {
      if (s.tab && s.tab !== __backTab) setTab(s.tab, { fromHistory: true });
      __backShowSidebar(s.overlay === 'sidebar');
      if (s.overlay === 'setup') { show('setupView'); }
      else if (!$('setupView').hidden) { show(state.me ? 'appView' : 'loginView'); }
      const addForm = $('addUserForm');
      if (addForm) { addForm.hidden = s.overlay !== 'addUser';
        $('toggleAddUser').textContent = addForm.hidden ? 'إظهار إضافة مستخدم' : 'إخفاء إضافة مستخدم'; }
    } else {
      __backShowSidebar(false);
      if (!$('setupView').hidden && state.me) show('appView');
    }
  } finally { __backApplying = false; }
});
__backReplace(__backTab, null); // seed initial entry; back here exits the site
function setTab(which, opts) {
  if (['monitor', 'users', 'groups', 'audit'].indexOf(which) < 0) which = 'monitor';
  if (which === 'audit' && state.me && state.me.role !== 'Owner') which = 'monitor';
  __backTabChange(which, opts);
  __backShowSidebar(false);
  try { localStorage.setItem('eduneers_owner_tab', which); } catch (e) {}
  $("tabMonitor").classList.toggle("active", which === "monitor");
  $("monitorPane").hidden = which !== "monitor";
  if (which === "monitor") renderMonitor();
  $("tabUsers").classList.toggle("active", which === "users");
  $("tabGroups").classList.toggle("active", which === "groups");
  $("tabAudit").classList.toggle("active", which === "audit");
  [["tabMonitor", "monitor"], ["tabUsers", "users"], ["tabGroups", "groups"], ["tabAudit", "audit"]]
    .forEach(([id, key]) => $(id).setAttribute("aria-selected", key === which ? "true" : "false"));
  $("auditPane").hidden = which !== "audit";
  if (which === "audit" && state.me && state.me.role === "Owner") loadAudit();
  $("usersPane").hidden = which !== "users";
  $("groupsPane").hidden = which !== "groups";
}
setTimeout(() => { const v = localStorage.getItem('eduneers_owner_tab'); if (v && v !== 'monitor') setTab(v, { restore: true }); }, 800);
$("tabMonitor").addEventListener("click", () => setTab("monitor"));
$("tabUsers").addEventListener("click", () => setTab("users"));
$("tabGroups").addEventListener("click", () => setTab("groups"));
$("tabAudit").addEventListener("click", () => setTab("audit"));
const ACTION_AR = {
  setup: "تهيئة السجل", login: "تسجيل دخول", logout: "تسجيل خروج",
  addUser: "إضافة مستخدم", updateUser: "تعديل مستخدم",
  setGroupSheet: "ربط شيت جروب", setGroupRound: "تحديد راوند جروب",
  setStudentFile: "ربط ملف طالب فردي", deleteStudentFile: "حذف رابط ملف طالب",
  setOnlineTasks: "تحديد محاضرات أونلاين", setCancelledTasks: "إلغاء تاسكات",
  markAttendance: "تسجيل حضور", bulkSet: "درجة للكل مرة واحدة",
  postAnnouncement: "نشر إعلان",
};
function describeAudit(r) {
  const tasks = String(r.details || "").split(",").filter(Boolean)
    .map((t) => "Task " + t.trim()).join("، ");
  if (r.action === "setOnlineTasks") return tasks ? "المحاضرات الأونلاين: " + tasks : "مفيش محاضرات أونلاين";
  if (r.action === "setCancelledTasks") return tasks ? "التاسكات الملغية: " + tasks : "مفيش تاسكات ملغية";
  return [r.target, r.details].filter(Boolean).join(" · ");
}
async function loadAudit() {
  const box = $("auditList");
  box.innerHTML = '<p class="hint">جاري تحميل السجل…</p>';
  try {
    const out = await api("listAudit");
    box.innerHTML = (out.audit || []).map((r) =>
      '<div class="audit-row"><b>' + escapeHtml(ACTION_AR[r.action] || r.action) + '</b>' +
      (describeAudit(r) ? ' — ' + escapeHtml(describeAudit(r)) : '') +
      '<div class="hint">بواسطة ' + escapeHtml(r.actorEmail) + ' · ' +
      new Date(r.timestamp).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" }) +
      '</div></div>').join('')
      || '<p class="hint">السجل فاضي.</p>';
  } catch (e) { box.innerHTML = '<p class="error">' + escapeHtml(e.message) + '</p>'; }
}

/* ---------- قواعد واجهة متوافقة مع السيرفر ---------- */
const isOwner = () => state.me && state.me.role === "Owner";
const isHighRole = (role) => role === "Owner" || role === "CO-Founder";
function assignableRoles() {
  return isOwner() ? ROLES : ROLES.filter((r) => !isHighRole(r));
}
function groupOptions(selected, allowEmpty) {
  let html = allowEmpty ? `<option value="">— من غير جروب —</option>` : "";
  html += LETTERS.map((l) =>
    `<option value="${l}" ${l === selected ? "selected" : ""}>Group ${l}</option>`).join("");
  return html;
}
function roleOptions(selected) {
  const roles = assignableRoles().includes(selected) ? assignableRoles() : [selected, ...assignableRoles()];
  return roles.map((r) =>
    `<option value="${r}" ${r === selected ? "selected" : ""}>${r}</option>`).join("");
}

/* ---------- إضافة مستخدم ---------- */
function buildAddFormOptions() {
  $("newRole").innerHTML = assignableRoles()
    .map((r) => `<option value="${r}">${r}</option>`).join("");
  $("newRole").value = "Coordinator";
  $("newGroup").innerHTML = groupOptions("", true);
}
$("toggleAddUser").addEventListener("click", () => {
  const form = $("addUserForm");
  if (form.hidden) { form.hidden = false; __backPush(__backTab, 'addUser'); }
  else { const cur = history.state;
    if (cur && cur.eduneersBack && cur.overlay === 'addUser') { history.back(); return; }
    form.hidden = true; }
  $("toggleAddUser").textContent = form.hidden ? "إظهار إضافة مستخدم" : "إخفاء إضافة مستخدم";
});
$("addUserForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const payload = {
    name: $("newName").value.trim(),
    email: $("newEmail").value.trim(),
    role: $("newRole").value,
    group: $("newGroup").value,
  };
  if ((payload.role === "Coordinator" || payload.role === "Cadre") && !payload.group) {
    showError("اختار جروب للمستخدم، الجروب إلزامي للكوردينيتور والكادر.");
    return;
  }
  setLoading(true);
  try {
    await api("addUser", payload);
    showOk(`تمت إضافة ${payload.name} (${payload.role}${payload.group ? " / Group " + payload.group : ""}) ✅`);
    $("addUserForm").reset();
    buildAddFormOptions();
    await loadAll();
  } catch (e) {
    showError(e.message);
  } finally {
    setLoading(false);
  }
});

/* ---------- قائمة المستخدمين ---------- */
$("userSearch").addEventListener("input", renderUsers);

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const ROLE_ORDER = { "Owner": 0, "CO-Founder": 1, "Team Manager": 2, "Cadre Manager": 3, "Coordinator": 4, "Cadre": 5 };

function userSection(u) {
  return ADMIN_ROLES.includes(u.role) ? "الإدارة" : "Group " + (u.group || "—");
}

function sortUsers(list) {
  return list.slice().sort((a, b) => {
    const aAdmin = ADMIN_ROLES.includes(a.role), bAdmin = ADMIN_ROLES.includes(b.role);
    if (aAdmin !== bAdmin) return aAdmin ? -1 : 1;
    if (aAdmin) {
      const ra = ROLE_ORDER[a.role] ?? 99, rb = ROLE_ORDER[b.role] ?? 99;
      if (ra !== rb) return ra - rb;
    } else {
      const ga = a.group || "ZZ", gb = b.group || "ZZ";
      if (ga !== gb) return ga < gb ? -1 : 1;
      const ra = ROLE_ORDER[a.role] ?? 99, rb = ROLE_ORDER[b.role] ?? 99;
      if (ra !== rb) return ra - rb;
    }
    return String(a.name || "").localeCompare(String(b.name || ""), "ar");
  });
}

function renderMonitor() {
  const users = state.users || [], groups = state.groups || [];
  if (!users.length && !groups.length) {
    $("kpiGrid").innerHTML = '<p class="hint">جاري تحميل بيانات المنظومة…</p>';
    $("roleChart").innerHTML = ""; $("groupsChart").innerHTML = "";
    return;
  }
  const active = users.filter((u) => u.status === "active");
  const linked = groups.filter((g) => g.sheetId);
  const coordinators = active.filter((u) => u.role === "Coordinator").length;
  const cadres = active.filter((u) => u.role === "Cadre").length;
  const kpi = (v, label, icon, cls) =>
    `<div class="kpi ${cls}"><span>${label}</span><b>${v}</b><i>${icon}</i></div>`;
  $("kpiGrid").innerHTML =
    kpi(active.length, "مستخدم نشط", "👥", "kpi-blue") +
    kpi(linked.length + " / " + groups.length, "جروب مربوط بشيت", "🔗", "kpi-green") +
    kpi(coordinators, "كوردينيتور", "🧭", "kpi-pink") +
    kpi(cadres, "كادر", "✅", "kpi-cyan");
  $("taskFlags").innerHTML =
    '<p class="flag-line">🌐 محاضرات أونلاين: <b>' +
    (state.onlineTasks.length ? state.onlineTasks.map((t) => "Task " + t).join("، ") : "مفيش") + "</b></p>" +
    '<p class="flag-line">🚫 تاسكات ملغية: <b>' +
    (state.cancelledTasks.length ? state.cancelledTasks.map((t) => "Task " + t).join("، ") : "مفيش") + "</b></p>";
  const roles = ["Owner", "CO-Founder", "Team Manager", "Cadre Manager", "Coordinator", "Cadre"];
  const colors = ["#4f46e5", "#7c3aed", "#0ea5a4", "#f59e0b", "#16a34a", "#ec4899"];
  const counts = roles.map((r) => active.filter((u) => u.role === r).length);
  const total = Math.max(1, active.length);
  $("roleChart").innerHTML =
    '<div class="level-count">عدد المستخدمين النشطين <b>' + active.length + "</b></div>" +
    '<div class="stacked-bar">' + roles.map((r, i) => counts[i]
      ? `<div style="width:${100 * counts[i] / total}%;background:${colors[i]}" title="${r}: ${counts[i]}"></div>` : "").join("") + "</div>" +
    '<div class="level-legend">' + roles.map((r, i) =>
      `<span><i style="background:${colors[i]}"></i>${r} <b>${counts[i]}</b></span>`).join("") + "</div>";
  $("groupsChart").innerHTML = groups.map((g) =>
    `<div class="bar-row"><span>Group ${g.letter}</span>
       <div class="bar-track"><div class="bar-fill ${g.sheetId ? "good" : "fail"}"
         style="width:${g.sheetId ? 100 : 4}%"></div></div>
       <span>${g.sheetId ? "✓" : "—"}</span></div>`).join("");
  if (state.me && state.me.role === "Owner") {
    api("listAudit", {}, { silent: true }).then((out) => {
      $("recentAudit").innerHTML = (out.audit || []).slice(0, 8).map((r) =>
        '<div class="audit-row"><b>' + escapeHtml(ACTION_AR[r.action] || r.action) + "</b>" +
        (describeAudit(r) ? " — " + escapeHtml(describeAudit(r)) : "") +
        '<div class="hint">' + escapeHtml(r.actorEmail) + "</div></div>").join("")
        || '<p class="hint">السجل فاضي.</p>';
    }).catch(() => { $("recentAudit").innerHTML = '<p class="hint">مش قادر أجيب السجل دلوقتي.</p>'; });
  }
}
function renderUsers() {
  $("tabAudit").hidden = !(state.me && state.me.role === "Owner");
  const q = $("userSearch").value.trim().toLowerCase();
  const list = sortUsers(state.users.filter((u) =>
    !q || [u.name, u.email, u.role, "group " + u.group].join(" ").toLowerCase().includes(q)));
  $("usersCount").textContent = `(${state.users.length})`;
  $("usersEmpty").hidden = list.length > 0;

  let lastSection = "";
  $("usersList").innerHTML = list.map((u) => {
    const section = userSection(u);
    const heading = section !== lastSection
      ? `<h3 class="users-section">${escapeHtml(section)}</h3>` : "";
    lastSection = section;
    const isSelf = u.email === state.me.email;
    const lockedHigh = !isOwner() && isHighRole(u.role);
    const editLocked = lockedHigh || !canWrite();
    return heading + `
    <article class="user-card ${u.status !== "active" ? "disabled-user" : ""}" data-email="${escapeHtml(u.email)}">
      <div class="user-head">
        <div>
          <div class="user-name">${escapeHtml(u.name)}${isSelf ? " (إنت)" : ""}</div>
          <div class="user-email">${escapeHtml(u.email)}</div>
        </div>
        <div class="chips">
          <span class="chip role">${escapeHtml(u.role)}</span>
          ${u.group ? `<span class="chip">Group ${escapeHtml(u.group)}</span>` : ""}
          <span class="chip ${u.status === "active" ? "" : "off"}">${u.status === "active" ? "نشط" : "موقوف"}</span>
        </div>
      </div>
      <div class="user-edit">
        <label class="field"><span>الاسم</span>
          <input class="f-name" type="text" value="${escapeHtml(u.name)}" ${editLocked ? "disabled" : ""}></label>
        <label class="field"><span>الدور</span>
          <select class="f-role" ${editLocked || isSelf ? "disabled" : ""}>${roleOptions(u.role)}</select></label>
        <label class="field"><span>الجروب</span>
          <select class="f-group" ${editLocked ? "disabled" : ""}>${groupOptions(u.group, true)}</select></label>
        <label class="field"><span>الحالة</span>
          <select class="f-status" ${editLocked || isSelf ? "disabled" : ""}>
            <option value="active" ${u.status === "active" ? "selected" : ""}>نشط</option>
            <option value="disabled" ${u.status === "disabled" ? "selected" : ""}>موقوف</option>
          </select></label>
        <button class="btn primary save-user" type="button" ${editLocked ? "disabled" : ""}>حفظ</button>
      </div>
      ${!canWrite() ? `<p class="hint">👁️ دورك متابعة بس، التعديل للمالك والكوفاوندر والتيم مانجر.</p>`
        : lockedHigh ? `<p class="hint">🔒 المالك بس يقدر يعدّل Owner وCO-Founder.</p>` : ""}
      ${isSelf ? `<p class="hint">دورك وحالتك مقفولين عليك، عشان محدش يرقّي نفسه.</p>` : ""}
    </article>`;
  }).join("");

  document.querySelectorAll(".user-card .save-user").forEach((btn) => {
    btn.addEventListener("click", () => saveUser(btn.closest(".user-card")));
  });
}

async function saveUser(card) {
  const email = card.dataset.email;
  const payload = {
    email,
    name: card.querySelector(".f-name").value.trim(),
    role: card.querySelector(".f-role").value,
    group: card.querySelector(".f-group").value,
    status: card.querySelector(".f-status").value,
  };
  if ((payload.role === "Coordinator" || payload.role === "Cadre") && !payload.group) {
    showError("اختار جروب للمستخدم، الجروب إلزامي للكوردينيتور والكادر.");
    return;
  }
  setLoading(true);
  try {
    await api("updateUser", payload);
    showOk(`تم حفظ تعديلات ${payload.name} ✅`);
    await loadAll();
  } catch (e) {
    showError(e.message);
  } finally {
    setLoading(false);
  }
}

/* ---------- الجروبات ---------- */
function renderGroups() {
  $("groupsGrid").innerHTML = state.groups.map((g) => `
    <article class="group-card" data-letter="${escapeHtml(g.letter)}">
      <div class="group-head">
        <span class="group-name">Group ${escapeHtml(g.letter)}</span>
        <span class="chip ${g.status === "active" ? "" : "off"}">${g.status === "active" ? "الشيت مربوط" : "لسه من غير شيت"}</span>
      </div>
      ${g.sheetUrl
        ? `<a href="${escapeHtml(g.sheetUrl)}">فتح الشيت الجماعي ↗</a>`
        : `<p class="hint">الكوردينيتور يقدر يضيف رابط شيته بنفسه، أو الصقه إنت هنا.</p>`}
      ${canWrite() ? `<div class="group-edit">
        <input class="g-url" type="url" dir="ltr" placeholder="رابط الشيت الجماعي https://docs.google.com/spreadsheets/d/…"
               value="${escapeHtml(g.sheetUrl)}">
        <input class="g-sync" type="url" dir="ltr" placeholder="رابط المزامنة الفورية (اختياري) https://script.google.com/macros/s/…/exec"
               value="${escapeHtml(g.syncUrl || "")}">
        <button class="btn primary save-group" type="button">حفظ روابط Group ${escapeHtml(g.letter)}</button>
      </div>` : ""}
      <div class="group-edit">
        <label class="field"><span>الراوند (EDUR)</span>
          <input class="g-round" type="number" min="1" value="${escapeHtml(g.round || "11")}" ${isOwner() ? "" : "disabled"}></label>
        ${isOwner() ? `<button class="btn save-round" type="button">حفظ راوند Group ${escapeHtml(g.letter)}</button>`
          : `<p class="hint">تحديد الراوند للمالك بس.</p>`}
      </div>
      ${g.updatedBy ? `<p class="hint">آخر تحديث: ${escapeHtml(g.updatedBy)}</p>` : ""}
    </article>`).join("");

  document.querySelectorAll(".group-card .save-group").forEach((btn) => {
    btn.addEventListener("click", () => saveGroup(btn.closest(".group-card")));
  });
  document.querySelectorAll(".group-card .save-round").forEach((btn) => {
    btn.addEventListener("click", () => saveRound(btn.closest(".group-card")));
  });
}

async function saveGroup(card) {
  const letter = card.dataset.letter;
  const sheetUrl = card.querySelector(".g-url").value.trim();
  const syncUrl = card.querySelector(".g-sync").value.trim();
  if (sheetUrl && !/\/spreadsheets\/d\/[A-Za-z0-9_-]+/.test(sheetUrl) &&
      !/^[A-Za-z0-9_-]{20,}$/.test(sheetUrl)) {
    showError("رابط شيت Group " + letter + " مش رابط Google Sheets. الصق رابط الشيت الجماعي نفسه (فيه /spreadsheets/d/)، مش رابط فولدر ولا رابط مزامنة.");
    return;
  }
  if (syncUrl && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(syncUrl)) {
    showError("رابط مزامنة Group " + letter + " مش شكل Web App. لازم يبدأ بـ https://script.google.com/macros/s/ وينتهي بـ /exec.");
    return;
  }
  setLoading(true);
  try {
    await api("setGroupSheet", { letter, sheetUrl, syncUrl });
    showOk(sheetUrl
      ? `تم ربط شيت Group ${letter} ✅ — اتأكد إن حساب الباك إند له صلاحية Editor على الشيت، وإن الكوردينيتور مشارك عليه كمحرر، وإلا الدرجات والحضور مش هيوصلوا.`
      : `تم مسح رابط شيت Group ${letter}.`);
    await loadAll();
  } catch (e) {
    showError(e.message);
  } finally {
    setLoading(false);
  }
}

async function saveRound(card) {
  const letter = card.dataset.letter;
  const round = card.querySelector(".g-round").value.trim();
  setLoading(true);
  try {
    await api("setGroupRound", { letter, round });
    showOk(`راوند Group ${letter} بقت EDUR${round} ✅`);
    await loadAll();
  } catch (e) {
    showError(e.message);
  } finally {
    setLoading(false);
  }
}

/* ---------- البداية ---------- */
if (backendUrl()) restoreOrLogin();
else openSetup();

/* قائمة المنصة الجانبية */
const menuBtn = document.getElementById('menuBtn');
if (menuBtn) {
  menuBtn.onclick = __backOpenSidebar;
const closeSidebar = __backCloseSidebar;
  document.getElementById('sidebarClose').onclick = closeSidebar;
  document.getElementById('sidebarOverlay').onclick = closeSidebar;
}

/* Bootstrap 5 theme sync */
(function () {
  const sync = () => {
    const dark = document.body.classList.contains('dark') ||
      document.body.classList.contains('dark-mode') ||
      document.documentElement.dataset.theme === 'dark';
    document.documentElement.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
  };
  sync();
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();

/* تزامن فوري للدخول والخروج بين المواقع التلاتة */
window.addEventListener('storage', (e) => {
  if (e.key !== 'eduneers_shared_session') return;
  if ((e.oldValue || null) === (e.newValue || null)) return; // مفيش تغيير حقيقي
  if (!e.newValue) {
    // خروج من موقع تاني: امسح الكاش المحلي عشان ما يدخلش ببيانات قديمة
    for (const k of ['eduneers_attendance_cache','eduneers_dashboard_cache','eduneers_grades_cache','eduneers_id_token_fallback','gk-auth'])
      try { localStorage.removeItem(k); } catch (err) {}
  }
  location.reload();
});
/* eduneers_shared_session_sync */
