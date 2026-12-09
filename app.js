import {
  DAYS,
  PERIODS,
  BREAKS,
  COURSE_COLORS,
  INITIAL_ENROLLED_SECTIONS,
  SAMPLE_CATALOG,
} from './data.js';

const STORAGE_KEYS = {
  ENROLLED: 'uni_sched_enrolled_v1',
  CATALOG: 'uni_sched_catalog_v2',
};

const DAY_LABEL_TO_ID = {
  'الأحد': 'sun',
  'الاحد': 'sun',
  'أحد': 'sun',
  'احد': 'sun',
  'الإثنين': 'mon',
  'الاثنين': 'mon',
  'إثنين': 'mon',
  'اثنين': 'mon',
  'الثلاثاء': 'tue',
  'ثلاثاء': 'tue',
  'الأربعاء': 'wed',
  'الاربعاء': 'wed',
  'أربعاء': 'wed',
  'اربعاء': 'wed',
  'الخميس': 'thu',
  'خميس': 'thu',
};

const state = {
  catalog: loadFromStorage(STORAGE_KEYS.CATALOG, SAMPLE_CATALOG),
  enrolledIds: loadFromStorage(
    STORAGE_KEYS.ENROLLED,
    INITIAL_ENROLLED_SECTIONS.map((s) => s.id)
  ),
  selectedSlot: null, // { day: 'sun', startPeriod: 3, endPeriod: 4 }
  isDragging: false,
  dragAnchor: null, // { day, period }
  searchQuery: '',
  hideConflicts: true,
  hideEnrolled: true,
  hideEnrolledCourses: false,
  typeFilter: 'all',
  hoveredSectionId: null,
  activeModalSectionId: null,
};

sanitizeCatalogColors();

const el = {
  grid: document.getElementById('schedule-grid'),
  availableList: document.getElementById('available-list'),
  enrolledList: document.getElementById('enrolled-list'),
  panelTitle: document.getElementById('panel-title'),
  panelSubtitle: document.getElementById('panel-subtitle'),
  panelCount: document.getElementById('panel-count'),
  enrolledCount: document.getElementById('enrolled-count'),
  selectionBadge: document.getElementById('selection-badge'),
  selectionBadgeText: document.getElementById('selection-badge-text'),
  statCourses: document.getElementById('stat-courses'),
  statSections: document.getElementById('stat-sections'),
  statHours: document.getElementById('stat-hours'),
  searchInput: document.getElementById('search-input'),
  toggleHideConflicts: document.getElementById('toggle-hide-conflicts'),
  toggleHideEnrolled: document.getElementById('toggle-hide-enrolled'),
  toggleHideEnrolledCourses: document.getElementById('toggle-hide-enrolled-courses'),
  toast: document.getElementById('toast'),
};

function safeColor(value, fallback) {
  const v = String(value ?? '').trim();
  return /^#[0-9a-f]{3,8}$/i.test(v) ? v : fallback;
}

function makeId(prefix) {
  const rand = globalThis.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

function sanitizeCatalogColors() {
  if (!Array.isArray(state.catalog)) return;
  state.catalog.forEach((s) => {
    if (s) s.color = safeColor(s.color, '#64748b');
  });
}

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEYS.CATALOG, JSON.stringify(state.catalog));
    localStorage.setItem(STORAGE_KEYS.ENROLLED, JSON.stringify(state.enrolledIds));
  } catch (error) {
    console.error('تعذر حفظ الجدول محلياً:', error);
    showToast('تعذر حفظ التغييرات في المتصفح. تحقق من مساحة التخزين.');
  }
}

function getEnrolledSections() {
  return state.catalog.filter((s) => state.enrolledIds.includes(s.id));
}

function getDayLabel(dayId) {
  return DAYS.find((d) => d.id === dayId)?.label ?? dayId;
}

/**
 * الفترات الفعلية لكل يوم (تنازلياً مثل البوابة) بصرف النظر عن تقسيمها إلى مربعات
 */
function sectionPeriodsByDay(section) {
  const map = new Map();
  section.blocks.forEach((b) => {
    const set = map.get(b.day) || new Set();
    for (let p = b.startPeriod; p <= b.endPeriod; p++) set.add(p);
    map.set(b.day, set);
  });
  return DAYS.filter((d) => map.has(d.id)).map((d) => ({
    day: d.id,
    periods: [...map.get(d.id)].sort((a, b) => b - a),
  }));
}

function countSectionPeriods(section) {
  return sectionPeriodsByDay(section).reduce((n, d) => n + d.periods.length, 0);
}

function formatSectionPeriods(section) {
  return sectionPeriodsByDay(section)
    .map((d) => `${getDayLabel(d.day)}: ${d.periods.join(',')}`)
    .join(' • ');
}

// تجميع المربعات حسب اليوم والقاعة (للقائمة المطبوعة): الخميس 10,4,3
function cleanRoom(room) {
  return /^[-–—\s]*$/.test(String(room ?? '')) ? '' : String(room);
}

function groupBlocksByDayAndRoom(blocks) {
  const groups = new Map();
  blocks.forEach((b) => {
    const room = cleanRoom(b.room);
    const key = `${b.day}|${room}`;
    const g = groups.get(key) || { day: b.day, room, set: new Set() };
    for (let p = b.startPeriod; p <= b.endPeriod; p++) g.set.add(p);
    groups.set(key, g);
  });
  return [...groups.values()].map((g) => ({
    day: g.day,
    room: g.room,
    periods: [...g.set].sort((a, b) => b - a),
  }));
}

function splitIntoRuns(sortedNums) {
  const runs = [];
  let start = sortedNums[0];
  for (let i = 1; i <= sortedNums.length; i++) {
    if (i === sortedNums.length || sortedNums[i] !== sortedNums[i - 1] + 1) {
      runs.push([start, sortedNums[i - 1]]);
      start = sortedNums[i];
    }
  }
  return runs;
}

function formatPeriodRange(startPeriod, endPeriod) {
  const start = PERIODS.find((p) => p.num === startPeriod);
  const end = PERIODS.find((p) => p.num === endPeriod);
  if (!start || !end) return `فترة ${startPeriod}-${endPeriod}`;
  const label = startPeriod === endPeriod ? `فترة ${startPeriod}` : `فترة ${startPeriod}-${endPeriod}`;
  return `${label} (${start.start} - ${end.end})`;
}

/**
 * التحقق من وجود تعارض بين شعبة مرشحة والمواد المسجلة حالياً
 */
function findConflicts(candidateSection) {
  const enrolled = getEnrolledSections();
  const conflicts = [];

  for (const existing of enrolled) {
    if (existing.id === candidateSection.id) continue;
    for (const cBlock of candidateSection.blocks) {
      for (const eBlock of existing.blocks) {
        if (cBlock.day !== eBlock.day) continue;
        const overlaps =
          cBlock.startPeriod <= eBlock.endPeriod &&
          cBlock.endPeriod >= eBlock.startPeriod;
        if (overlaps) {
          conflicts.push({
            withSection: existing,
            day: cBlock.day,
            periodStart: Math.max(cBlock.startPeriod, eBlock.startPeriod),
            periodEnd: Math.min(cBlock.endPeriod, eBlock.endPeriod),
          });
        }
      }
    }
  }
  return conflicts;
}

/**
 * التحقق مما إذا كانت الشعبة تغطي أو تتقاطع مع الوقت المحدد في الجدول
 */
function matchesSelectedSlot(section) {
  if (!state.selectedSlot) return true;
  const { day, startPeriod, endPeriod } = state.selectedSlot;
  return section.blocks.some(
    (b) =>
      b.day === day &&
      b.startPeriod <= endPeriod &&
      b.endPeriod >= startPeriod
  );
}

const SORTED_BREAKS = [...BREAKS].sort((a, b) => a.beforePeriod - b.beforePeriod);

// رقم صف الشبكة لفترة معينة (الصف 1 للعناوين، وصفوف الاستراحة تُدرج بين الفترات)
function gridRowOfPeriod(num) {
  return num + 1 + SORTED_BREAKS.filter((b) => b.beforePeriod <= num).length;
}

function renderGrid() {
  el.grid.innerHTML = '';

  // ارتفاعات الصفوف: العناوين، ثم كل فترة، وبينها صفوف الاستراحة الرفيعة
  const rowSpecs = ['var(--hdr-h)'];
  PERIODS.forEach((p) => {
    SORTED_BREAKS.filter((b) => b.beforePeriod === p.num).forEach(() => rowSpecs.push('var(--break-h)'));
    rowSpecs.push('var(--row-h)');
  });
  el.grid.style.gridTemplateRows = rowSpecs.join(' ');

  // Corner
  const corner = document.createElement('div');
  corner.className = 'grid-corner';
  corner.textContent = 'الفترة / الوقت';
  corner.style.gridColumn = '1';
  corner.style.gridRow = '1';
  el.grid.appendChild(corner);

  // Day Headers (col 2..6 in RTL)
  DAYS.forEach((day, idx) => {
    const header = document.createElement('div');
    header.className = 'grid-day-header';
    header.textContent = day.label;
    header.style.gridColumn = String(idx + 2);
    header.style.gridRow = '1';
    el.grid.appendChild(header);
  });

  // Mandatory breaks (thin gray line)
  SORTED_BREAKS.forEach((brk) => {
    const row = gridRowOfPeriod(brk.beforePeriod) - 1;

    const label = document.createElement('div');
    label.className = 'grid-break-label';
    label.style.gridColumn = '1';
    label.style.gridRow = String(row);
    label.textContent = `استراحة ${brk.start} - ${brk.end}`;
    el.grid.appendChild(label);

    const line = document.createElement('div');
    line.className = 'grid-break-line';
    line.style.gridColumn = '2 / 7';
    line.style.gridRow = String(row);
    line.title = `استراحة إلزامية ${brk.start} - ${brk.end}`;
    el.grid.appendChild(line);
  });

  // Period Labels & Empty Cells
  PERIODS.forEach((period, pIdx) => {
    const row = gridRowOfPeriod(period.num);
    const label = document.createElement('div');
    label.className = 'grid-period-label';
    label.style.gridColumn = '1';
    label.style.gridRow = String(row);
    label.innerHTML = `
      <span class="period-num">فترة ${period.num}</span>
      <span class="period-time">${period.start} - ${period.end}</span>
    `;
    el.grid.appendChild(label);

    DAYS.forEach((day, dIdx) => {
      const col = dIdx + 2;
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.dataset.day = day.id;
      cell.dataset.period = String(period.num);
      cell.style.gridColumn = String(col);
      cell.style.gridRow = String(row);

      if (
        state.selectedSlot &&
        state.selectedSlot.day === day.id &&
        period.num >= state.selectedSlot.startPeriod &&
        period.num <= state.selectedSlot.endPeriod
      ) {
        cell.classList.add('is-selected');
      }

      cell.addEventListener('mousedown', (e) => {
        e.preventDefault();
        state.isDragging = true;
        state.dragAnchor = { day: day.id, period: period.num };
        state.selectedSlot = {
          day: day.id,
          startPeriod: period.num,
          endPeriod: period.num,
        };
        updateSelectionVisuals();
      });

      cell.addEventListener('mouseenter', () => {
        if (!state.isDragging || !state.dragAnchor) return;
        if (state.dragAnchor.day !== day.id) return;
        const minP = Math.min(state.dragAnchor.period, period.num);
        const maxP = Math.max(state.dragAnchor.period, period.num);
        state.selectedSlot = {
          day: day.id,
          startPeriod: minP,
          endPeriod: maxP,
        };
        updateSelectionVisuals();
      });

      el.grid.appendChild(cell);
    });
  });

  // Enrolled Course Blocks
  const enrolled = getEnrolledSections();
  enrolled.forEach((section) => {
    section.blocks.forEach((block) => {
      const dayIdx = DAYS.findIndex((d) => d.id === block.day);
      if (dayIdx === -1) return;

      const isSinglePeriod = block.startPeriod === block.endPeriod;
      const card = document.createElement('div');
      card.className = `course-block ${isSinglePeriod ? 'is-single-period' : ''} ${
        section.closed ? 'is-closed' : ''
      }`;
      card.style.backgroundColor = section.color;
      card.style.gridColumn = String(dayIdx + 2);
      card.style.gridRow = `${gridRowOfPeriod(block.startPeriod)} / ${gridRowOfPeriod(block.endPeriod) + 1}`;
      card.title = `${section.name} (${section.crn})${
        section.closed ? ' - شعبة مغلقة' : ''
      } - اضغط للتفاصيل أو الحذف`;

      card.innerHTML = `
        <div class="course-block-top">
          <span class="course-info-dot" title="تفاصيل الشعبة">i</span>
          <span class="course-type-pill">${section.closed ? 'مغلقة • ' : ''}${block.type}</span>
        </div>
        <div class="course-block-title">${escapeHtml(section.name)}</div>
        <div class="course-block-meta">شعبة ${escapeHtml(section.crn)}</div>
      `;

      card.addEventListener('click', () => openCourseModal(section.id));
      el.grid.appendChild(card);
    });
  });

  // Hover Ghost Preview
  if (state.hoveredSectionId) {
    const hovered = state.catalog.find((s) => s.id === state.hoveredSectionId);
    if (hovered && !state.enrolledIds.includes(hovered.id)) {
      const conflicts = findConflicts(hovered);
      const hasConflict = conflicts.length > 0;

      hovered.blocks.forEach((block) => {
        const dayIdx = DAYS.findIndex((d) => d.id === block.day);
        if (dayIdx === -1) return;
        const ghost = document.createElement('div');
        ghost.className = `ghost-block ${hasConflict ? 'is-conflict' : ''}`;
        ghost.style.gridColumn = String(dayIdx + 2);
        ghost.style.gridRow = `${gridRowOfPeriod(block.startPeriod)} / ${gridRowOfPeriod(block.endPeriod) + 1}`;
        ghost.innerHTML = `
          <span>${escapeHtml(hovered.name)}</span>
          <small>${block.type} • ${hasConflict ? 'تعارض!' : 'معاينة'}</small>
        `;
        el.grid.appendChild(ghost);
      });
    }
  }
}

function updateSelectionVisuals() {
  document.querySelectorAll('.grid-cell').forEach((cell) => {
    const day = cell.dataset.day;
    const p = Number(cell.dataset.period);
    const active =
      state.selectedSlot &&
      state.selectedSlot.day === day &&
      p >= state.selectedSlot.startPeriod &&
      p <= state.selectedSlot.endPeriod;
    cell.classList.toggle('is-selected', Boolean(active));
  });

  if (state.selectedSlot) {
    el.selectionBadge.hidden = false;
    el.selectionBadgeText.textContent = `${getDayLabel(state.selectedSlot.day)} • ${formatPeriodRange(
      state.selectedSlot.startPeriod,
      state.selectedSlot.endPeriod
    )}`;
  } else {
    el.selectionBadge.hidden = true;
  }

  renderAvailableList();
}

function courseKeyOf(s) {
  return String(s.code || s.name || s.id).replace(/\s+/g, '').toUpperCase();
}

function renderAvailableList() {
  const q = state.searchQuery.trim().toLowerCase();

  let items = state.catalog.map((section) => {
    const isEnrolled = state.enrolledIds.includes(section.id);
    const conflicts = findConflicts(section);
    return { section, isEnrolled, conflicts };
  });

  if (state.selectedSlot) {
    items = items.filter(({ section }) => matchesSelectedSlot(section));
    el.panelTitle.textContent = `المتاح يوم ${getDayLabel(state.selectedSlot.day)}`;
    el.panelSubtitle.textContent = formatPeriodRange(
      state.selectedSlot.startPeriod,
      state.selectedSlot.endPeriod
    );
  } else {
    el.panelTitle.textContent = 'كل المواد المتاحة';
    el.panelSubtitle.textContent = 'اضغط على أي خانة وقت في الجدول للتصفية حسب الوقت';
  }

  if (state.hideEnrolled) {
    items = items.filter(({ isEnrolled }) => !isEnrolled);
  }

  if (state.hideEnrolledCourses) {
    const enrolledCourseKeys = new Set(getEnrolledSections().map(courseKeyOf));
    items = items.filter(({ section }) => !enrolledCourseKeys.has(courseKeyOf(section)));
  }

  if (state.hideConflicts) {
    items = items.filter(({ conflicts }) => conflicts.length === 0);
  }

  if (state.typeFilter !== 'all') {
    items = items.filter(({ section }) =>
      section.blocks.some((b) => b.type === state.typeFilter)
    );
  }

  if (q) {
    items = items.filter(({ section }) => {
      const hay = `${section.name} ${section.code} ${section.crn} ${section.instructor ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  el.panelCount.textContent = String(items.length);
  el.availableList.innerHTML = '';

  if (items.length === 0) {
    el.availableList.innerHTML = `
      <div class="empty-state">
        لا توجد شعب مطابقة لهذا الوقت أو الفلاتر الحالية.
        <br />
        جرّب إلغاء تحديد الوقت أو إظهار الشعب المتعارضة.
      </div>
    `;
    return;
  }

  const openItems = items.filter(({ section }) => !section.closed);
  const closedItems = items.filter(({ section }) => Boolean(section.closed));

  function createSectionCard({ section, isEnrolled, conflicts }) {
    const card = document.createElement('div');
    const hasConflict = conflicts.length > 0;
    card.className = `section-card ${hasConflict ? 'is-conflict' : ''} ${
      section.closed ? 'is-closed' : ''
    }`;
    card.style.setProperty('--card-color', section.color);

    const slotsHtml = section.blocks
      .map(
        (b) =>
          `<div>• <strong>${getDayLabel(b.day)}</strong>: ${formatPeriodRange(
            b.startPeriod,
            b.endPeriod
          )} (${b.type})${b.room ? ` • القاعة ${escapeHtml(b.room)}` : ''}</div>`
      )
      .join('');

    const conflictHtml = hasConflict
      ? `<div class="conflict-note">⚠ يتعارض مع: ${conflicts
          .map((c) => `${escapeHtml(c.withSection.name)} (${getDayLabel(c.day)})`)
          .join('، ')}</div>`
      : '';

    card.innerHTML = `
      <div class="section-card-head">
        <div>
          <h4 class="section-title">${escapeHtml(section.name)}</h4>
          <div class="section-periods">الفترات: ${escapeHtml(formatSectionPeriods(section))}</div>
          <span class="section-code">${escapeHtml(section.code || '')} ${
      section.instructor ? `• ${escapeHtml(section.instructor)}` : ''
    }</span>
        </div>
        <div class="section-badges">
          ${section.closed ? `<span class="mini-badge mini-badge--closed">شعبة مغلقة</span>` : ''}
          <span class="mini-badge">${section.hours} س</span>
          <span class="mini-badge mini-badge--crn">#${escapeHtml(section.crn)}</span>
        </div>
      </div>
      <div class="section-slots">${slotsHtml}</div>
      ${conflictHtml}
      <div class="section-card-foot">
        <span class="section-code">${countSectionPeriods(section)} فترات أسبوعياً</span>
        ${
          isEnrolled
            ? `<button class="btn btn-sm btn-danger" data-action="remove">إزالة</button>`
            : `<button class="btn btn-sm btn-primary" data-action="add" ${
                hasConflict ? 'disabled title="يوجد تعارض"' : ''
              }>${section.closed ? '+ إضافة (كمخطط)' : '+ إضافة للجدول'}</button>`
        }
      </div>
    `;

    card.addEventListener('mouseenter', () => {
      state.hoveredSectionId = section.id;
      renderGrid();
    });
    card.addEventListener('mouseleave', () => {
      if (state.hoveredSectionId === section.id) {
        state.hoveredSectionId = null;
        renderGrid();
      }
    });

    const btn = card.querySelector('[data-action]');
    btn?.addEventListener('click', () => {
      if (btn.dataset.action === 'add') {
        addSection(section.id);
      } else {
        removeSection(section.id);
      }
    });

    return card;
  }

  openItems.forEach((item) => {
    el.availableList.appendChild(createSectionCard(item));
  });

  if (closedItems.length > 0) {
    const divider = document.createElement('div');
    divider.className = 'closed-section-divider';
    divider.innerHTML = `
      <span>شعب مغلقة (تحتاج موافقة القسم)</span>
      <span class="count-badge count-badge--sm">${closedItems.length}</span>
    `;
    el.availableList.appendChild(divider);

    closedItems.forEach((item) => {
      el.availableList.appendChild(createSectionCard(item));
    });
  }
}

function renderEnrolledDrawerAndStats() {
  const enrolled = getEnrolledSections();
  const totalHours = computeCourseHours(enrolled).total;
  const uniqueCourses = new Set(enrolled.map((s) => s.code || s.name)).size;

  el.statCourses.textContent = String(uniqueCourses);
  el.statSections.textContent = String(enrolled.length);
  el.statHours.textContent = String(totalHours);
  el.enrolledCount.textContent = String(enrolled.length);

  el.enrolledList.innerHTML = '';
  if (enrolled.length === 0) {
    el.enrolledList.innerHTML = `<span class="subtitle">الجدول فارغ حالياً</span>`;
    return;
  }

  enrolled.forEach((sec) => {
    const chip = document.createElement('span');
    chip.className = 'enrolled-chip';
    chip.innerHTML = `
      <span class="enrolled-dot"></span>
      <span>${escapeHtml(sec.name)}</span>
      <small>(${escapeHtml(sec.crn)})</small>
      <button class="enrolled-remove" title="حذف من الجدول">&times;</button>
    `;
    chip.querySelector('.enrolled-dot').style.background = safeColor(sec.color, '#64748b');
    chip.querySelector('.enrolled-remove').addEventListener('click', () => removeSection(sec.id));
    el.enrolledList.appendChild(chip);
  });
}

function addSection(sectionId) {
  if (state.enrolledIds.includes(sectionId)) return;
  const sec = state.catalog.find((s) => s.id === sectionId);
  if (!sec) return;

  const conflicts = findConflicts(sec);
  if (conflicts.length > 0) {
    showToast('لا يمكن الإضافة لوجود تعارض في الوقت');
    return;
  }

  state.enrolledIds.push(sectionId);
  state.hoveredSectionId = null;
  saveState();
  renderAll();
  showToast(`تمت إضافة "${sec.name}" للجدول`);
}

function removeSection(sectionId) {
  const sec = state.catalog.find((s) => s.id === sectionId);
  state.enrolledIds = state.enrolledIds.filter((id) => id !== sectionId);
  saveState();
  renderAll();
  if (sec) showToast(`تمت إزالة "${sec.name}" من الجدول`);
}

function openCourseModal(sectionId) {
  const sec = state.catalog.find((s) => s.id === sectionId);
  if (!sec) return;
  state.activeModalSectionId = sectionId;

  document.getElementById('course-modal-title').textContent = sec.name;
  const slotsHtml = sec.blocks
    .map(
      (b) =>
        `<li><strong>${getDayLabel(b.day)}</strong>: ${formatPeriodRange(
          b.startPeriod,
          b.endPeriod
        )} — <span class="mini-badge">${b.type}</span></li>`
    )
    .join('');

  document.getElementById('course-modal-body').innerHTML = `
    <p><strong>رمز المادة:</strong> ${escapeHtml(sec.code || '-')}</p>
    <p><strong>رقم الشعبة / CRN:</strong> <code>${escapeHtml(sec.crn)}</code></p>
    <p><strong>الساعات المعتمدة:</strong> ${sec.hours} ساعات</p>
    ${sec.instructor ? `<p><strong>المحاضر:</strong> ${escapeHtml(sec.instructor)}</p>` : ''}
    <p><strong>الفترات:</strong> ${escapeHtml(formatSectionPeriods(sec))} (${countSectionPeriods(sec)} فترات أسبوعياً)</p>
    <p><strong>المواعيد:</strong></p>
    <ul style="padding-right: 18px; margin: 4px 0;">${slotsHtml}</ul>
  `;

  document.getElementById('course-modal').hidden = false;
}

/**
 * الساعات تُحسب مرة واحدة لكل مقرر (النظري والعملي لنفس المقرر لا يضاعفان الساعات)
 * owners: الشعب التي تُعرض عليها الساعات في قائمة الطباعة
 */
function computeCourseHours(sections) {
  const best = new Map();
  sections.forEach((s) => {
    const key = String(s.code || s.name || s.id).replace(/\s+/g, '').toUpperCase();
    const hours = Number(s.hours) || 0;
    const cur = best.get(key);
    if (!cur || hours > cur.hours) best.set(key, { id: s.id, hours });
  });
  const values = [...best.values()];
  return {
    total: values.reduce((sum, v) => sum + v.hours, 0),
    owners: new Set(values.map((v) => v.id)),
  };
}

/**
 * قائمة التسجيل المطبوعة: المقرر، المحاضرات (أرقام الفترات)، القاعة، المحاضر
 */
function renderPrintList() {
  const container = document.getElementById('print-list');
  if (!container) return;

  const enrolled = [...getEnrolledSections()].sort(
    (a, b) =>
      String(a.code || a.name).localeCompare(String(b.code || b.name), 'ar') ||
      String(a.crn).localeCompare(String(b.crn), 'ar', { numeric: true })
  );
  const { total, owners } = computeCourseHours(enrolled);
  const hasRooms = enrolled.some((s) => s.blocks.some((b) => cleanRoom(b.room)));

  const periodsText = (b) => {
    const list = [];
    for (let p = b.endPeriod; p >= b.startPeriod; p--) list.push(p);
    return list.join(',');
  };

  const rows = enrolled
    .map((s) => {
      const types = [...new Set(s.blocks.map((b) => b.type))];
      const pills = types.map((t) => `<span class="pl-pill">${escapeHtml(t)}</span>`).join('');
      const hoursPill = owners.has(s.id)
        ? `<span class="pl-pill">${escapeHtml(String(Number(s.hours) || 0))}س</span>`
        : '';
      const closedPill = s.closed ? '<span class="pl-pill pl-pill--closed">مغلقة</span>' : '';
      const groups = groupBlocksByDayAndRoom(s.blocks);
      const lines = groups
        .map(
          (g) =>
            `<div class="pl-line"><span class="pl-day">${escapeHtml(getDayLabel(g.day))}:</span> <span class="pl-ltr">${g.periods.join(',')}</span></div>`
        )
        .join('');
      const roomLines = groups
        .map(
          (g) =>
            `<div class="pl-line">${g.room ? `القاعة <span class="pl-ltr">${escapeHtml(g.room)}</span>` : '—'}</div>`
        )
        .join('');

      return `<tr>
        <td class="pl-course">
          <div class="pl-course-name">${escapeHtml(s.name)}</div>
          <div class="pl-meta">
            <span class="pl-ltr">${escapeHtml(s.code || '')}</span>${pills}
            <span>الشعبة <strong>${escapeHtml(s.crn)}</strong></span>${hoursPill}${closedPill}
          </div>
        </td>
        <td>${lines}</td>
        ${hasRooms ? `<td>${roomLines}</td>` : ''}
        <td>${escapeHtml(s.instructor || '—')}</td>
      </tr>`;
    })
    .join('');

  container.innerHTML = `
    <h2 class="pl-title">المقررات المختارة للتسجيل</h2>
    <table class="pl-table">
      <thead>
        <tr>
          <th>المقرر</th>
          <th>المحاضرات</th>
          ${hasRooms ? '<th>القاعة</th>' : ''}
          <th>المحاضر</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="pl-total">مجموع الساعات: <strong>${total}</strong></div>
  `;
}

function renderAll() {
  renderGrid();
  updateSelectionVisuals();
  renderEnrolledDrawerAndStats();
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2600);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * محلل النصوص و JSON لاستيراد المواد
 */
function normalizeDigits(value) {
  return String(value ?? '').replace(/[٠-٩۰-۹]/g, (digit) =>
    String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10)
  );
}

function normalizeImportedBlocks(blocks, fallbackType = 'نظري') {
  if (!Array.isArray(blocks)) return [];
  return blocks.map((block) => {
    const day = String(block.day || '').trim();
    const startPeriod = Number(normalizeDigits(block.startPeriod));
    const endPeriod = Number(normalizeDigits(block.endPeriod ?? block.startPeriod));
    if (!DAYS.some((item) => item.id === day) ||
        !Number.isInteger(startPeriod) || !Number.isInteger(endPeriod) ||
        startPeriod < 1 || endPeriod > 13 || endPeriod < startPeriod) return null;
    return { day, startPeriod, endPeriod, type: block.type === 'عملي' ? 'عملي' : fallbackType, ...(block.room ? { room: String(block.room) } : {}) };
  }).filter(Boolean);
}

function parseImportedData(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((item, idx) => {
      // تنسيق بوابة الجامعة: [بيانات المقرر متعددة الأسطر، الساعات، الحالة، اليوم/الفترات/القاعة، المحاضر]
      if (Array.isArray(item)) {
        const meta = String(item[0] ?? '').split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
        const schedule = String(item[3] ?? '').split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
        const name = meta[0] || 'مادة مستوردة';
        const code = meta.find((v) => /^[A-Za-z]{1,5}\s*\d{2,5}$/i.test(v)) || '';
        const sectionMatch = meta.join(' ').match(/(?:الشعبة|شعبة)\s*([\d٠-٩۰-۹]+)/);
        const type = meta.some((v) => /عملي|معمل/.test(v)) ? 'عملي' : 'نظري';
        const blocks = [];
        const dayMap = [
          [/الأحد|الاحد/, 'sun'], [/الاثنين|الإثنين|الاثنين/, 'mon'],
          [/الثلاثاء/, 'tue'], [/الأربعاء|الاربعاء/, 'wed'], [/الخميس/, 'thu'],
        ];
        for (let i = 0; i < schedule.length; i++) {
          const day = dayMap.find(([re]) => re.test(schedule[i]));
          if (!day) continue;
          const numsLine = normalizeDigits(schedule[i + 1] || '');
          const nums = numsLine.match(/\d+/g)?.map(Number).filter((n) => n >= 1 && n <= 13) || [];
          if (!nums.length) continue;
          const sorted = [...new Set(nums)].sort((a, b) => a - b);
          const room = /القاعة|قاعة/.test(schedule[i + 2] || '') ? (schedule[i + 3] || '') : '';
          splitIntoRuns(sorted).forEach(([runStart, runEnd]) =>
            blocks.push({ day: day[1], startPeriod: runStart, endPeriod: runEnd, type, ...(room ? { room } : {}) })
          );
        }
        if (!blocks.length) return null;
        return {
          id: makeId('imp'), code, name,
          crn: normalizeDigits(sectionMatch?.[1] || `000${idx}`),
          hours: Math.min(6, Math.max(1, Number(normalizeDigits(item[1])) || 2)),
          color: COURSE_COLORS[idx % COURSE_COLORS.length],
          instructor: String(item[4] || ''),
          closed: /مغلق|مغلقة|مكتمل|غير متاح/i.test(String(item[2] || '')),
          blocks,
        };
      }
      if (!item || typeof item !== 'object') return null;
      const type = item.type === 'عملي' ? 'عملي' : 'نظري';
      return {
        id: makeId('imp'),
        code: String(item.code || ''),
        name: String(item.name || 'مادة مستوردة'),
        crn: normalizeDigits(item.crn || `000${idx}`),
        hours: Math.min(6, Math.max(1, Number(normalizeDigits(item.hours)) || 3)),
        color: safeColor(item.color, COURSE_COLORS[idx % COURSE_COLORS.length]),
        instructor: String(item.instructor || ''),
        closed: Boolean(item.closed),
        blocks: normalizeImportedBlocks(item.blocks, type),
      };
    }).filter((item) => item && item.blocks.length);
  }

  const dayEntries = [
    ['الأحد', 'sun'], ['الاحد', 'sun'], ['أحد', 'sun'], ['احد', 'sun'], ['ح', 'sun'],
    ['الإثنين', 'mon'], ['الاثنين', 'mon'], ['إثنين', 'mon'], ['اثنين', 'mon'], ['ن', 'mon'],
    ['الثلاثاء', 'tue'], ['ثلاثاء', 'tue'], ['ث', 'tue'],
    ['الأربعاء', 'wed'], ['الاربعاء', 'wed'], ['أربعاء', 'wed'], ['اربعاء', 'wed'], ['ر', 'wed'],
    ['الخميس', 'thu'], ['خميس', 'thu'], ['خ', 'thu'],
  ];
  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim());
  const results = [];
  lines.forEach((line, idx) => {
    const parts = line.split('|').map((part) => part.trim());
    if (parts.length < 5) return;
    const [code, name, crn, typeRaw, schedRaw, hoursRaw] = parts;
    const type = typeRaw.includes('عملي') ? 'عملي' : 'نظري';
    const hours = Math.min(6, Math.max(1, Number(normalizeDigits(hoursRaw)) || 3));
    const blocks = [];
    schedRaw.split(/[،,؛;]/).forEach((segment) => {
      const normalized = normalizeDigits(segment);
      const match = dayEntries.find(([label]) => label.length > 1 ? normalized.includes(label) : new RegExp(`(?:^|[\\s،,;/])${label}(?=$|[\\s،,;/])`).test(normalized));
      if (!match) return;
      const range = normalized.match(/(?:فترة\s*)?(\d{1,2})(?:\s*(?:-|–|—|إلى)\s*(\d{1,2}))?/);
      if (!range) return;
      const startPeriod = Number(range[1]);
      const endPeriod = Number(range[2] || range[1]);
      if (startPeriod < 1 || endPeriod > 13 || endPeriod < startPeriod) return;
      blocks.push({ day: match[1], startPeriod, endPeriod, type });
    });
    if (blocks.length) results.push({
      id: `txt-${Date.now()}-${idx}`, code, name, crn: normalizeDigits(crn), hours,
      color: COURSE_COLORS[(state.catalog.length + idx) % COURSE_COLORS.length],
      instructor: '', blocks,
    });
  });
  return results;
}

// --- Manual Add Slot Rows ---
function addManualSlotRow() {
  const list = document.getElementById('manual-slots-list');
  const row = document.createElement('div');
  row.className = 'slot-row';
  const daysOpts = DAYS.map((d) => `<option value="${d.id}">${d.label}</option>`).join('');
  const periodsOpts = PERIODS.map(
    (p) => `<option value="${p.num}">فترة ${p.num} (${p.start})</option>`
  ).join('');

  row.innerHTML = `
    <select class="slot-day">${daysOpts}</select>
    <select class="slot-start">${periodsOpts}</select>
    <select class="slot-end">${periodsOpts}</select>
    <button type="button" class="btn btn-sm btn-ghost" title="حذف">&times;</button>
  `;
  row.querySelector('button').addEventListener('click', () => row.remove());
  list.appendChild(row);
}

// --- Event Listeners ---
document.addEventListener('mouseup', () => {
  state.isDragging = false;
  state.dragAnchor = null;
});

document.getElementById('btn-clear-slot').addEventListener('click', () => {
  state.selectedSlot = null;
  updateSelectionVisuals();
});

el.searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderAvailableList();
});

el.toggleHideConflicts.addEventListener('change', (e) => {
  state.hideConflicts = e.target.checked;
  renderAvailableList();
});

el.toggleHideEnrolled.addEventListener('change', (e) => {
  state.hideEnrolled = e.target.checked;
  renderAvailableList();
});

el.toggleHideEnrolledCourses.addEventListener('change', (e) => {
  state.hideEnrolledCourses = e.target.checked;
  renderAvailableList();
});

document.querySelectorAll('.type-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.type-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    state.typeFilter = tab.dataset.type;
    renderAvailableList();
  });
});

document.getElementById('btn-load-sample').addEventListener('click', () => {
  state.enrolledIds = INITIAL_ENROLLED_SECTIONS.map((s) => s.id);
  saveState();
  renderAll();
  showToast('تمت استعادة جدولك الحالي');
});

document.getElementById('btn-clear-schedule').addEventListener('click', () => {
  state.enrolledIds = [];
  saveState();
  renderAll();
  showToast('تم تفريغ الجدول');
});

document.getElementById('btn-copy-crns').addEventListener('click', async () => {
  const enrolled = getEnrolledSections();
  if (enrolled.length === 0) {
    showToast('الجدول فارغ!');
    return;
  }
  const text = enrolled.map((s) => `${s.crn} (${s.name})`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast('تم نسخ أرقام الشعب للحافظة');
  } catch {
    showToast('تعذر النسخ التلقائي');
  }
});

document.getElementById('btn-print').addEventListener('click', () => {
  document.body.classList.remove('print-list-mode');
  window.print();
});

document.getElementById('btn-print-list').addEventListener('click', () => {
  if (getEnrolledSections().length === 0) {
    showToast('الجدول فارغ!');
    return;
  }
  renderPrintList();
  document.body.classList.add('print-list-mode');
  window.print();
});

window.addEventListener('afterprint', () => {
  document.body.classList.remove('print-list-mode');
});

document.getElementById('btn-remove-from-modal').addEventListener('click', () => {
  if (state.activeModalSectionId) {
    removeSection(state.activeModalSectionId);
    document.getElementById('course-modal').hidden = true;
  }
});

document.getElementById('btn-import-modal').addEventListener('click', () => {
  document.getElementById('import-modal').hidden = false;
});

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.closeModal).hidden = true;
  });
});

document.querySelectorAll('.import-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.import-tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.import-pane').forEach((p) => (p.hidden = true));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.importTab}`).hidden = false;
  });
});

document.getElementById('btn-parse-import').addEventListener('click', () => {
  const feedback = document.getElementById('import-feedback');
  try {
    const imported = parseImportedData(document.getElementById('import-textarea').value);
    if (imported.length === 0) {
      feedback.hidden = false;
      feedback.textContent = 'لم يتم التعرف على شعب صالحة. تأكد من الصيغة.';
      return;
    }
    const { added, skipped, updated } = addImportedToCatalog(imported);
    saveState();
    renderAll();
    feedback.hidden = false;
    feedback.textContent = `تمت إضافة ${added} شعبة${updated ? ` وتحديث ${updated} شعبة موجودة` : ''} بنجاح!${skipped ? ` (تم تجاهل ${skipped} مكررة)` : ''}`;
  } catch (err) {
    feedback.hidden = false;
    feedback.textContent = `خطأ في قراءة البيانات: ${err.message}`;
  }
});

document.getElementById('btn-export-json').addEventListener('click', async () => {
  const json = JSON.stringify(state.catalog, null, 2);
  document.getElementById('import-textarea').value = json;
  try {
    await navigator.clipboard.writeText(json);
    showToast('تم نسخ الكتالوج بصيغة JSON');
  } catch {
    showToast('تم عرض JSON في الصندوق');
  }
});

document.getElementById('btn-add-slot-row').addEventListener('click', addManualSlotRow);

document.getElementById('manual-course-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('m-name').value.trim();
  const code = document.getElementById('m-code').value.trim();
  const crn = document.getElementById('m-crn').value.trim();
  const type = document.getElementById('m-type').value;
  const hours = Number(document.getElementById('m-hours').value) || 3;
  const instructor = document.getElementById('m-instructor').value.trim();

  const rows = [...document.querySelectorAll('#manual-slots-list .slot-row')];
  const blocks = rows.map((row) => {
    const day = row.querySelector('.slot-day').value;
    const p1 = Number(row.querySelector('.slot-start').value);
    const p2 = Number(row.querySelector('.slot-end').value);
    return {
      day,
      startPeriod: Math.min(p1, p2),
      endPeriod: Math.max(p1, p2),
      type,
    };
  });

  if (blocks.length === 0) {
    showToast('أضف موعداً واحداً على الأقل');
    return;
  }

  state.catalog.unshift({
    id: `man-${Date.now()}`,
    code,
    name,
    crn,
    hours,
    instructor,
    color: COURSE_COLORS[state.catalog.length % COURSE_COLORS.length],
    blocks,
  });

  saveState();
  renderAll();
  e.target.reset();
  document.getElementById('import-modal').hidden = true;
  showToast(`تمت إضافة "${name}" للكتالوج`);
});

function fromBase64Utf8(b64) {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const DEMO_PREFIX = 'demo-';

/**
 * يضيف الشعب المستوردة للكتالوج مع تجاهل المكرر،
 * ويحذف المواد التجريبية عند أول استيراد حقيقي.
 */
function addImportedToCatalog(imported) {
  const isDemo = (id) => String(id).startsWith(DEMO_PREFIX);
  if (imported.length && state.catalog.some((s) => isDemo(s.id))) {
    state.catalog = state.catalog.filter((s) => !isDemo(s.id));
    state.enrolledIds = state.enrolledIds.filter((id) => !isDemo(id));
  }

  const typesOf = (s) => [...new Set((s.blocks || []).map((b) => b.type))].sort().join('+');
  const blocksKey = (s) =>
    (s.blocks || [])
      .map((b) => `${b.day}${b.startPeriod}-${b.endPeriod}${b.type}`)
      .sort()
      .join('|');
  // هوية الشعبة: النظري والعملي لنفس المقرر قد يحملان نفس رقم الشعبة، فالنوع جزء من الهوية
  const identityOf = (s) => `${s.code}::${s.name}::${s.crn}::${typesOf(s)}`;

  const existingByIdentity = new Map(state.catalog.map((s) => [identityOf(s), s]));
  const batchKeys = new Set();
  const fresh = [];
  let updated = 0;
  let skipped = 0;

  imported.forEach((item) => {
    const fullKey = `${identityOf(item)}::${blocksKey(item)}`;
    if (batchKeys.has(fullKey)) {
      skipped++;
      return;
    }
    batchKeys.add(fullKey);

    const existing = existingByIdentity.get(identityOf(item));
    if (!existing) {
      fresh.push(item);
      return;
    }
    if (blocksKey(existing) === blocksKey(item)) {
      skipped++;
      return;
    }
    // نفس الشعبة لكن مواعيدها تغيّرت (مثلاً بعد إصلاح قراءة الفترات): تُحدَّث مكانها
    existing.blocks = item.blocks;
    existing.hours = item.hours;
    existing.closed = item.closed;
    if (item.instructor) existing.instructor = item.instructor;
    updated++;
  });

  state.catalog.unshift(...fresh);
  return { added: fresh.length, skipped, updated };
}

function handleHashImport() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#import=')) return;

  try {
    const encoded = decodeURIComponent(hash.slice('#import='.length));
    const jsonStr = fromBase64Utf8(encoded);
    const imported = parseImportedData(jsonStr);
    history.replaceState(null, '', window.location.pathname + window.location.search);
    if (imported.length === 0) {
      showToast('لم يتم التعرف على شعب صالحة في الرابط');
      return;
    }

    const { added, skipped, updated } = addImportedToCatalog(imported);
    saveState();
    showToast(`تم استيراد ${added} شعبة جديدة${updated ? ` وتحديث ${updated} شعبة موجودة` : ''}!${skipped ? ` (تم تجاهل ${skipped} مكررة)` : ''}`);
  } catch (err) {
    showToast(`تعذر استيراد البيانات تلقائياً: ${err.message}`);
  }
}

// مزامنة التغييرات بين تبويبات المتصفح المفتوحة (حتى لا يمسح تبويب قديم ما استوردته في تبويب جديد)
window.addEventListener('storage', (e) => {
  if (e.key !== null && e.key !== STORAGE_KEYS.CATALOG && e.key !== STORAGE_KEYS.ENROLLED) return;
  state.catalog = loadFromStorage(STORAGE_KEYS.CATALOG, SAMPLE_CATALOG);
  state.enrolledIds = loadFromStorage(
    STORAGE_KEYS.ENROLLED,
    INITIAL_ENROLLED_SECTIONS.map((s) => s.id)
  );
  sanitizeCatalogColors();
  renderAll();
});

// إغلاق النوافذ بالضغط على الخلفية أو زر Escape
document.querySelectorAll('.modal-backdrop').forEach((modal) => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop').forEach((m) => (m.hidden = true));
  }
});

// ضبط موضع اللوحة الجانبية حسب ارتفاع الشريط العلوي الفعلي
const topbarEl = document.querySelector('.topbar');
if (topbarEl) {
  const syncTopbarHeight = () =>
    document.documentElement.style.setProperty('--topbar-h', `${topbarEl.offsetHeight}px`);
  syncTopbarHeight();
  window.addEventListener('resize', syncTopbarHeight);
}

// Init
handleHashImport();
addManualSlotRow();
renderAll();
