const statusEl = document.getElementById('status');
const appUrlInput = document.getElementById('app-url');

// عدّل هذا الرابط إلى رابط موقعك على GitHub Pages قبل نشر الإضافة
const DEFAULT_APP_URL = 'https://mr-a101.github.io/schedule-organizer';

try {
  appUrlInput.value = localStorage.getItem('appUrl') || DEFAULT_APP_URL;
} catch {
  appUrlInput.value = DEFAULT_APP_URL;
}
appUrlInput.addEventListener('input', () => {
  try {
    localStorage.setItem('appUrl', appUrlInput.value.trim());
  } catch {
    // تجاهل أخطاء التخزين
  }
});

function getBaseUrl() {
  const url = appUrlInput.value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url) || /YOUR-USERNAME/.test(url)) {
    throw new Error('اكتب رابط مُنظّم الجدول الصحيح في الخانة أسفل النافذة.');
  }
  return url;
}

function showStatus(msg, isError = false) {
  statusEl.hidden = false;
  statusEl.textContent = msg;
  statusEl.className = `status ${isError ? 'is-error' : ''}`;
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

/**
 * دالة تُحقن داخل صفحة البوابة (أو الـ iframes التابعة لها) لاستخراج المقررات المطروحة
 */
function scrapeOfferedCoursesFromPage() {
  const DAY_PATTERNS = [
    { id: 'sun', regex: /(?:الأحد|الاحد|(?<![ء-ي])(?:أحد|احد)|(?:^|[\s،,;/])ح(?=$|[\s،,;/]))/ },
    { id: 'mon', regex: /(?:الإثنين|الاثنين|(?<![ء-ي])(?:إثنين|اثنين)|(?:^|[\s،,;/])ن(?=$|[\s،,;/]))/ },
    { id: 'tue', regex: /(?:الثلاثاء|(?<![ء-ي])ثلاثاء|(?:^|[\s،,;/])ث(?=$|[\s،,;/]))/ },
    { id: 'wed', regex: /(?:الأربعاء|الاربعاء|(?<![ء-ي])(?:أربعاء|اربعاء)|(?:^|[\s،,;/])ر(?=$|[\s،,;/]))/ },
    { id: 'thu', regex: /(?:الخميس|(?<![ء-ي])خميس|(?:^|[\s،,;/])خ(?=$|[\s،,;/]))/ },
  ];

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
      // تجاهل الـ iframes ذات النطاق المختلف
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

    // تقسيم النص حسب السطور أو الفواصل في حال وجود أكثر من موعد لنفس الشعبة
    const segments = combined.split(/\r?\n|؛|;/).map((s) => s.trim()).filter(Boolean);
    const chunks = segments.length > 0 ? segments : [combined];

    chunks.forEach((chunk) => {
      const matchedDays = [];
      DAY_PATTERNS.forEach((d) => {
        if (d.regex.test(chunk)) matchedDays.push(d.id);
      });

      // إذا كانت الأيام في عمود منفصل ولم تتكرر في السطر
      if (matchedDays.length === 0 && dayText) {
        DAY_PATTERNS.forEach((d) => {
          if (d.regex.test(dayText)) matchedDays.push(d.id);
        });
      }

      if (matchedDays.length === 0) return;

      // 1) محاولة قراءة وقت بصيغة HH:MM - HH:MM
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
        // 2) قراءة أرقام الفترات مباشرة (مثل 1-2 أو 3 أو 9 - 10)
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

  const docs = collectDocs(window);
  const extracted = [];
  const rawSampleRows = [];

  for (const doc of docs) {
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

        // تنسيق بوابة الجامعة ذات الأعمدة الخمسة، حيث تُجمع بيانات المقرر في خلايا متعددة الأسطر.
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
            blocks.push({ day: day.id, startPeriod: sorted[0], endPeriod: sorted.length > 1 ? sorted[sorted.length - 1] : sorted[0], type, ...(room ? { room } : {}) });
          }
          if (blocks.length) {
            extracted.push({
              id: `ext-${normalizeDigits(sectionMatch?.[1] || idx + 1)}-${extracted.length}`,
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
          extracted.push({
            id: `ext-${String(crn).replace(/\s+/g, '')}-${extracted.length}`, 
            code,
            name,
            crn,
            hours,
            instructor,
            closed,
            blocks,
          });
        }
      });
    }
  }

  return { extracted, rawSampleRows };
}

async function runExtract() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error('لم يتم العثور على تبويب نشط.');
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: scrapeOfferedCoursesFromPage,
  });

  return result || { extracted: [], rawSampleRows: [] };
}

document.getElementById('send-btn').addEventListener('click', async () => {
  try {
    const { extracted, rawSampleRows } = await runExtract();
    if (extracted.length === 0) {
      showStatus(
        rawSampleRows.length > 0
          ? `تم العثور على ${rawSampleRows.length} صفاً ولكن بصيغة مختلفة. اضغط "نسخ عينة من جدول الصفحة" وأرسلها لي لضبطها.`
          : 'لم يتم العثور على جدول مقررات في هذه الصفحة.',
        true
      );
      return;
    }

    const baseUrl = getBaseUrl();
    const payload = encodeURIComponent(toBase64Utf8(JSON.stringify(extracted)));
    if (payload.length > 1500000) {
      showStatus('البيانات كبيرة جداً للفتح المباشر. استخدم زر "سحب ونسخ JSON فقط" ثم الصقها في المُنظّم.', true);
      return;
    }
    await chrome.tabs.create({ url: `${baseUrl}/#import=${payload}` });
    showStatus(`تم سحب ${extracted.length} شعبة وفتحها في مُنظّم الجدول!`);
  } catch (err) {
    showStatus(`حدث خطأ: ${err.message}`, true);
  }
});

document.getElementById('copy-json-btn').addEventListener('click', async () => {
  try {
    const { extracted } = await runExtract();
    if (extracted.length === 0) {
      showStatus('لم يتم استخراج شعب صالحة من هذه الصفحة.', true);
      return;
    }
    await navigator.clipboard.writeText(JSON.stringify(extracted, null, 2));
    showStatus(`تم نسخ ${extracted.length} شعبة بصيغة JSON!`);
  } catch (err) {
    showStatus(`حدث خطأ: ${err.message}`, true);
  }
});

document.getElementById('copy-raw-btn').addEventListener('click', async () => {
  try {
    const { rawSampleRows } = await runExtract();
    if (rawSampleRows.length === 0) {
      showStatus('لم يتم العثور على صفوف جدول في الصفحة.', true);
      return;
    }
    await navigator.clipboard.writeText(JSON.stringify(rawSampleRows, null, 2));
    showStatus(`تم نسخ عينة (${rawSampleRows.length} صفوف) للحافظة. الصقها في المحادثة!`);
  } catch (err) {
    showStatus(`حدث خطأ: ${err.message}`, true);
  }
});
