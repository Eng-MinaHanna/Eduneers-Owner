// إعدادات داشبورد المالك
window.EDUNEERS_OWNER_CONFIG = {
  // نفس OAuth Client ID بتاع Eduneers Tools (معرّف عام، مش سر).
  googleClientId: "1063537921701-5amqoj2gj4vp0ospec6i8fnm82ln9snu.apps.googleusercontent.com",
  // رابط الـBackend (Apps Script Web App). سيبه فاضي والمستخدم هيلصقه أول مرة
  // من شاشة الإعداد، أو حط الرابط هنا بعد النشر.
  backendUrl: "https://script.google.com/macros/s/AKfycbxC9pbr5METfO0xE-LujjCQCm_EbN3x61-st3f8PExRvCLQDaw3d1J5uI7Gx8M7ING_/exec"
};

// رابط config.js هو المرجع الموحّد؛ أي رابط Backend محفوظ مختلف من نشر قديم
// بيتمسح عشان ما يوجّهش أي موقع لخادم قديم ويرفض الجلسة المشتركة.
try {
  const savedBackend = (localStorage.getItem("eduneers_backend_url") || "").trim();
  if (savedBackend && savedBackend !== window.EDUNEERS_OWNER_CONFIG.backendUrl) {
    localStorage.removeItem("eduneers_backend_url");
  }
} catch (e) {}
