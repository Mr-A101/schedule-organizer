(function () {
if (window.__schedScraperBusy) return;
window.__schedScraperBusy = true;
var APP_URL = 'https://mr-a101.github.io/schedule-organizer';
async function scrapeOfferedCoursesFromPage() {
const MAX_PAGES = 80;
const DAY_PATTERNS = [
{ id: 'sun', regex: /(?:الأحد|الاحد|(?<![ء-ي])(?:أحد|احد)|(?:^|[\s،,;/])ح(?=$|[\s،,;/]))/ },
{ id: 'mon', regex: /(?:الإثنين|الاثنين|(?<![ء-ي])(?:إثنين|اثنين)|(?:^|[\s،,;/])ن(?=$|[\s،,;/]))/ },
{ id: 'tue', regex: /(?:الثلاثاء|(?<![ء-ي])ثلاثاء|(?:^|[\s،,;/])ث(?=$|[\s،,;/]))/ },
{ id: 'wed', regex: /(?:الأربعاء|الاربعاء|(?<![ء-ي])(?:أربعاء|اربعاء)|(?:^|[\s،,;/])ر(?=$|[\s،,;/]))/ },
{ id: 'thu', regex: /(?:الخميس|(?<![ء-ي])خميس|(?:^|[\s،,;/])خ(?=$|[\s،,;/]))/ },
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function normalizeDigits(value) {
return String(value || '').replace(/[٠-٩۰-۹]/g, (digit) =>
String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10)
);
}
function collectDocs(win, list = []) {
try {
if (win.document) list.push(win.document);
for (let i = 0; i < win.frames.length; i++) {
collectDocs(win.frames[i], list);
}
} catch {
}
return list;
}
function detectColumnMap(headers) {
const map = {
code: -1,
name: -1,
crn: -1,
type: -1,
hours: -1,
days: -1,
time: -1,
instructor: -1,
status: -1,
};
headers.forEach((h, i) => {
const t = h.replace(/\s+/g, ' ').trim();
if (map.code === -1 && /(رمز|رقم المقرر|كود)/.test(t)) map.code = i;
else if (map.name === -1 && /(اسم|المقرر|المادة)/.test(t)) map.name = i;
else if (map.crn === -1 && /(شعبة|الشعبة|المرجع|crn)/i.test(t)) map.crn = i;
else if (map.type === -1 && /(نشاط|النوع|نوع)/.test(t)) map.type = i;
else if (map.hours === -1 && /(ساع|وحدات)/.test(t)) map.hours = i;
else if (map.days === -1 && /(أيام|ايام|اليوم)/.test(t)) map.days = i;
else if (map.time === -1 && /(وقت|فترة|فترات|جدول|الزمن)/.test(t)) map.time = i;
else if (map.instructor === -1 && /(محاضر|أستاذ|استاذ|دكتور|عضو)/.test(t)) map.instructor = i;
else if (map.status === -1 && /(حالة|الحالة|مقاعد|متبقي|متاح|status|seats)/i.test(t)) map.status = i;
});
return map;
}
function detectIsClosed(tr, cells, statusCellText, fullRowText) {
const attrHints = Array.from(tr.querySelectorAll('[title], [alt]'))
.map((el) => `${el.getAttribute('title') || ''} ${el.getAttribute('alt') || ''}`)
.join(' ');
const combined = `${fullRowText} ${attrHints} ${tr.className || ''}`;
if (/(مغلق|مغلقة|مكتمل|غير متاح|closed|full)/i.test(combined)) {
return true;
}
if (statusCellText) {
const s = statusCellText.trim();
if (s === '0' || /^0\s*[/\\]/.test(s)) return true;
}
return false;
}
function parseBlocks(dayText, timeText, fullRowText) {
const combined = normalizeDigits(`${dayText} ${timeText}`.trim() || fullRowText);
const type = /عملي|معمل|تمارين|lab/i.test(fullRowText) ? 'عملي' : 'نظري';
const blocks = [];
const segments = combined.split(/\r?\n|؛|;/).map((s) => s.trim()).filter(Boolean);
const chunks = segments.length > 0 ? segments : [combined];
chunks.forEach((chunk) => {
const matchedDays = [];
DAY_PATTERNS.forEach((d) => {
if (d.regex.test(chunk)) matchedDays.push(d.id);
});
if (matchedDays.length === 0 && dayText) {
DAY_PATTERNS.forEach((d) => {
if (d.regex.test(dayText)) matchedDays.push(d.id);
});
}
if (matchedDays.length === 0) return;
const clockMatch = normalizeDigits(chunk).match(/(\d{1,2}):(\d{2})\s*(?:-|–|—|إلى)\s*(\d{1,2}):(\d{2})/);
let startPeriod = null;
let endPeriod = null;
if (clockMatch) {
const h1 = Number(clockMatch[1]);
const h2 = Number(clockMatch[3]);
const endHour = Math.floor((h2 * 60 + Number(clockMatch[4]) - 1) / 60);
startPeriod = Math.max(1, Math.min(13, h1 - 8 + 1));
endPeriod = Math.max(startPeriod, Math.min(13, endHour - 8 + 1));
} else {
const nums = [...normalizeDigits(timeText || chunk).matchAll(/(?<!\d)(1[0-3]|[1-9])(?!\d)/g)].map((m) => Number(m[1]));
if (nums.length >= 1) {
startPeriod = nums[0];
endPeriod = nums[1] ?? startPeriod;
if (endPeriod < startPeriod || endPeriod > 13) return;
}
}
if (startPeriod) {
matchedDays.forEach((day) => {
blocks.push({ day, startPeriod, endPeriod, type });
});
}
});
return blocks;
}
const extracted = [];
const rawSampleRows = [];
const seenKeys = new Set();
const notes = [];
let foundCount = 0;
let pagesScraped = 0;
let stopReason = '';
function addCourse(item) {
foundCount++;
const key = `${item.code}::${item.name}::${item.crn}::${item.blocks
.map((b) => `${b.day}${b.startPeriod}-${b.endPeriod}${b.type}`)
.sort()
.join('|')}`;
if (seenKeys.has(key)) return;
seenKeys.add(key);
item.id = `ext-${String(item.crn).replace(/\s+/g, '')}-${extracted.length}`;
extracted.push(item);
}
function scrapeTablesOnce(doc) {
const before = foundCount;
const tables = Array.from(doc.querySelectorAll('table'));
for (const table of tables) {
const rows = Array.from(table.querySelectorAll('tr'));
if (rows.length < 2) continue;
let headerRowIdx = 0;
let colMap = {};
for (let r = 0; r < Math.min(3, rows.length); r++) {
const candidateHeaders = Array.from(rows[r].querySelectorAll('th, td')).map((c) =>
c.innerText.trim()
);
if (candidateHeaders.length < 3) continue;
const candidateMap = detectColumnMap(candidateHeaders);
if (
candidateMap.crn !== -1 ||
candidateMap.name !== -1 ||
candidateMap.time !== -1 ||
candidateMap.code !== -1
) {
headerRowIdx = r;
colMap = candidateMap;
break;
}
}
const hasRelevantHeader =
colMap.crn !== -1 || colMap.name !== -1 || colMap.time !== -1 || colMap.code !== -1;
if (!hasRelevantHeader && rows.length < 4) continue;
rows.slice(headerRowIdx + 1).forEach((tr, idx) => {
const cells = Array.from(tr.querySelectorAll(':scope > td, :scope > th')).map((td) =>
td.innerText.trim()
);
if (cells.length < 3) return;
if (rawSampleRows.length < 15) {
rawSampleRows.push(cells);
}
const fullRowText = cells.join(' | ');
if (cells.length === 5 && /\n/.test(cells[0]) && /(?:الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس)/.test(cells[3])) {
const meta = cells[0].split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
const schedule = cells[3].split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
const name = meta[0] || 'مقرر';
const code = meta.find((v) => /^[A-Za-z]{1,5}\s*\d{2,5}$/i.test(v)) || '';
const sectionMatch = meta.join(' ').match(/(?:الشعبة|شعبة)\s*([\d٠-٩۰-۹]+)/);
const type = meta.some((v) => /عملي|معمل|تمارين/.test(v)) ? 'عملي' : 'نظري';
const blocks = [];
for (let i = 0; i < schedule.length; i++) {
const day = DAY_PATTERNS.find((d) => d.regex.test(schedule[i]));
if (!day) continue;
const nums = normalizeDigits(schedule[i + 1] || '').match(/\d+/g)?.map(Number).filter((n) => n >= 1 && n <= 13) || [];
if (!nums.length) continue;
const sorted = [...new Set(nums)].sort((a, b) => a - b);
const room = /القاعة|قاعة/.test(schedule[i + 2] || '') ? (schedule[i + 3] || '') : '';
// الفترات غير المتصلة (مثل 10,4,3) تُقسّم لمربعات منفصلة بدل مربع واحد طويل
let runStart = sorted[0];
for (let k = 1; k <= sorted.length; k++) {
  if (k === sorted.length || sorted[k] !== sorted[k - 1] + 1) {
    blocks.push({ day: day.id, startPeriod: runStart, endPeriod: sorted[k - 1], type, ...(room ? { room } : {}) });
    runStart = sorted[k];
  }
}
}
if (blocks.length) {
addCourse({
code, name, crn: normalizeDigits(sectionMatch?.[1] || String(idx + 1)),
hours: Math.max(1, Math.min(6, parseInt(normalizeDigits(cells[1]), 10) || 2)),
instructor: cells[4] || '',
closed: /مغلق|مغلقة|مكتمل|غير متاح/i.test(`${cells[2]} ${fullRowText}`),
blocks,
});
}
return;
}
const code = colMap.code !== -1 ? cells[colMap.code] : cells[0] || '';
const name = colMap.name !== -1 ? cells[colMap.name] : cells[1] || 'مقرر';
const crn = colMap.crn !== -1 ? cells[colMap.crn] : cells[2] || String(idx + 1);
const hoursRaw = colMap.hours !== -1 ? cells[colMap.hours] : '3';
const hours = parseInt(hoursRaw, 10) || 3;
const dayText = colMap.days !== -1 ? cells[colMap.days] : '';
const timeText = colMap.time !== -1 ? cells[colMap.time] : '';
const instructor = colMap.instructor !== -1 ? cells[colMap.instructor] : '';
const statusText = colMap.status !== -1 ? cells[colMap.status] : '';
const closed = detectIsClosed(tr, cells, statusText, fullRowText);
const blocks = parseBlocks(dayText, timeText, fullRowText);
if (blocks.length > 0 && name) {
addCourse({ code, name, crn, hours, instructor, closed, blocks });
}
});
}
return foundCount - before;
}
function tableSignature(doc) {
return Array.from(doc.querySelectorAll('table tr'))
.map((tr) => tr.innerText.trim())
.join('\n');
}
function isVisible(el) {
const r = el.getBoundingClientRect();
return r.width > 0 && r.height > 0;
}
function isHardDisabled(el) {
return Boolean(
el.disabled ||
el.getAttribute('aria-disabled') === 'true' ||
el.closest('[disabled], [aria-disabled="true"], .ui-state-disabled')
);
}
function isSoftDisabled(el) {
return Boolean(
/(^|\s|-|_)disabled(\s|-|_|$)/i.test(el.className?.toString?.() || '') ||
el.closest('.disabled, li.disabled, li.is-disabled')
);
}
function isDisabled(el) {
return isHardDisabled(el) || isSoftDisabled(el);
}
const snippet = (el) => (el ? el.outerHTML.replace(/\s+/g, ' ').slice(0, 220) : '');
const labelOf = (el) =>
`${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('rel') || ''} ${(el.innerText || '').trim()}`;
const NEXT_RE = /next|التالي|التالية|[›»>]/i;
const PREV_RE = /prev|previous|back|السابق|السابقة|[‹«<]/i;
function findPagerButtons(doc) {
const all = Array.from(doc.querySelectorAll('button, a, [role="button"]')).filter(isVisible);
let cands = all.filter((el) =>
el.closest('nav, [class*="pagina" i], [class*="pager" i], [aria-label*="pagina" i], [aria-label*="صفحات"]')
);
if (cands.length === 0) {
const tables = Array.from(doc.querySelectorAll('table'));
const lastTable = tables[tables.length - 1];
if (!lastTable) return [];
const bottom = lastTable.getBoundingClientRect().bottom;
cands = all.filter(
(el) => el.getBoundingClientRect().top >= bottom - 2 && (el.innerText || '').trim().length <= 3
);
}
return cands.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
}
function pickNext(cands, st) {
if (cands.length === 0) return null;
const byLabel = cands.filter((el) => NEXT_RE.test(labelOf(el)) && !PREV_RE.test(labelOf(el)));
if (byLabel.length === 1) return byLabel[0];
if (st.pos == null) {
const enabled = cands.filter((el) => !isDisabled(el));
if (cands.length >= 2 && enabled.length === 1) {
st.pos = cands.indexOf(enabled[0]) === cands.length - 1 ? 'last' : 'first';
} else {
st.pos = 'last';
}
}
return st.pos === 'last' ? cands[cands.length - 1] : cands[0];
}
async function waitForChange(doc, oldSig, timeout = 10000) {
const start = Date.now();
while (Date.now() - start < timeout) {
await sleep(150);
const s = tableSignature(doc);
if (s && s !== oldSig) {
let cur = s;
while (Date.now() - start < timeout) {
await sleep(350);
const again = tableSignature(doc);
if (again === cur) return true;
cur = again;
}
return true;
}
}
return false;
}
async function scrapeDocAllPages(doc) {
const st = { pos: null };
const seenSigs = new Set();
for (let page = 1; page <= MAX_PAGES; page++) {
const sig = tableSignature(doc);
if (seenSigs.has(sig)) {
stopReason = `تكرر محتوى الصفحة ${page} (رجعنا لصفحة سبق سحبها).`;
break;
}
seenSigs.add(sig);
const found = scrapeTablesOnce(doc);
if (found === 0) {
if (page === 1) return;
stopReason = `الصفحة ${page} لم أتعرف فيها على أي مقرر. بداية نصها: ${sig.slice(0, 120).replace(/\s+/g, ' ')}`;
break;
}
pagesScraped++;
const pfNexts = Array.from(doc.querySelectorAll('.ui-paginator-next')).filter(isVisible);
let next;
if (pfNexts.length > 0) {
next = pfNexts.find((el) => !isHardDisabled(el)) || pfNexts[0];
} else {
next = pickNext(findPagerButtons(doc), st);
}
if (!next) {
stopReason = `لم أجد أزرار تنقل في الصفحة ${page}.`;
break;
}
if (isHardDisabled(next)) {
stopReason = `انتهت الصفحات (زر التالي معطّل في الصفحة ${page}).`;
break;
}
const soft = isSoftDisabled(next);
next.scrollIntoView({ block: 'center' });
next.click();
const changed = await waitForChange(doc, sig, soft ? 3000 : 10000);
if (!changed) {
stopReason = soft
? `انتهت الصفحات عند ${page} (الزر معطّل شكلياً ولم يتغير الجدول).`
: `ضغطت التالي في الصفحة ${page} لكن الجدول لم يتغير: ${snippet(next)}`;
break;
}
if (page === MAX_PAGES) stopReason = `وصلت للحد الأقصى ${MAX_PAGES} صفحة.`;
}
}
const docs = collectDocs(window);
for (const doc of docs) {
await scrapeDocAllPages(doc);
}
if (stopReason) notes.push(`سبب التوقف: ${stopReason}`);
return { extracted, rawSampleRows, pages: pagesScraped, notes };
}
function toBase64Utf8(str) {
var bytes = new TextEncoder().encode(str);
var binary = '';
bytes.forEach(function (b) { binary += String.fromCharCode(b); });
return btoa(binary);
}
function copyText(text) {
if (navigator.clipboard && navigator.clipboard.writeText) {
return navigator.clipboard.writeText(text);
}
return new Promise(function (resolve, reject) {
try {
var ta = document.createElement('textarea');
ta.value = text;
ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
document.body.appendChild(ta);
ta.focus();
ta.select();
var ok = document.execCommand('copy');
ta.remove();
ok ? resolve() : reject(new Error('copy failed'));
} catch (e) {
reject(e);
}
});
}
var box = document.createElement('div');
box.setAttribute('dir', 'rtl');
box.style.cssText =
'position:fixed;top:12px;left:12px;right:12px;max-width:420px;margin:0 auto;z-index:2147483647;' +
'background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-radius:12px;' +
'box-shadow:0 10px 30px rgba(0,0,0,.28);padding:14px;font:14px/1.7 Tahoma,Arial,sans-serif;text-align:right;';
var title = document.createElement('div');
title.textContent = 'ساحب المقررات - مُنظّم الجدول';
title.style.cssText = 'font-weight:700;font-size:15px;margin-bottom:6px;';
var msg = document.createElement('div');
msg.style.cssText = 'font-size:13px;word-break:break-word;';
msg.textContent = 'جاري سحب كل الصفحات... لا تغلق الصفحة.';
var actions = document.createElement('div');
actions.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:10px;';
box.appendChild(title);
box.appendChild(msg);
box.appendChild(actions);
document.body.appendChild(box);
function closeBox() {
box.remove();
window.__schedScraperBusy = false;
}
function makeBtn(label, onClick, primary) {
var b = document.createElement('button');
b.type = 'button';
b.textContent = label;
b.style.cssText =
'width:100%;padding:12px;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;border:1px solid ' +
(primary ? '#0f766e' : '#cbd5e1') + ';background:' + (primary ? '#0f766e' : '#f8fafc') +
';color:' + (primary ? '#fff' : '#0f172a') + ';';
b.addEventListener('click', onClick);
return b;
}
scrapeOfferedCoursesFromPage()
.then(function (res) {
var list = res.extracted || [];
if (!list.length) {
msg.textContent = 'لم يتم العثور على جدول مقررات في هذه الصفحة. افتح صفحة المقررات المطروحة ثم أعد المحاولة.';
actions.appendChild(makeBtn('إغلاق', closeBox, false));
return;
}
var text = 'تم سحب ' + list.length + ' شعبة من ' + res.pages + ' صفحة.';
if (res.notes && res.notes.length) text += ' (' + res.notes.join(' ') + ')';
msg.textContent = text;
var json = JSON.stringify(list);
var url = APP_URL + '/#import=' + encodeURIComponent(toBase64Utf8(json));
actions.appendChild(
makeBtn('فتح في مُنظّم الجدول', function () {
var w = window.open(url, '_blank');
if (!w) window.location.href = url;
}, true)
);
actions.appendChild(
makeBtn('نسخ JSON', function () {
copyText(JSON.stringify(list, null, 2)).then(
function () { msg.textContent = 'تم نسخ ' + list.length + ' شعبة بصيغة JSON.'; },
function () { msg.textContent = 'تعذر النسخ التلقائي.'; }
);
}, false)
);
actions.appendChild(makeBtn('إغلاق', closeBox, false));
})
.catch(function (err) {
msg.textContent = 'حدث خطأ: ' + (err && err.message ? err.message : err);
actions.appendChild(makeBtn('إغلاق', closeBox, false));
});
})();
