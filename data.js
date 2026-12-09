export const DAYS = [
  { id: 'sun', label: 'الأحد' },
  { id: 'mon', label: 'الإثنين' },
  { id: 'tue', label: 'الثلاثاء' },
  { id: 'wed', label: 'الأربعاء' },
  { id: 'thu', label: 'الخميس' },
];

export const PERIODS = [
  { num: 1, start: '08:00', end: '08:50' },
  { num: 2, start: '09:00', end: '09:50' },
  { num: 3, start: '10:00', end: '10:50' },
  { num: 4, start: '11:00', end: '11:50' },
  // استراحة إلزامية 12:00 - 13:00
  { num: 5, start: '13:00', end: '13:50' },
  { num: 6, start: '14:00', end: '14:50' },
  // استراحة إلزامية 15:00 - 16:00
  { num: 7, start: '16:00', end: '16:50' },
  { num: 8, start: '17:00', end: '17:50' },
  { num: 9, start: '18:00', end: '18:50' },
  { num: 10, start: '19:00', end: '19:50' },
  { num: 11, start: '20:00', end: '20:50' },
  { num: 12, start: '21:00', end: '21:50' },
  { num: 13, start: '22:00', end: '22:50' },
];

/**
 * الاستراحات الإلزامية: تظهر كخط رمادي رفيع في الجدول قبل الفترة المحددة.
 * beforePeriod: رقم الفترة التي تأتي بعد الاستراحة مباشرة.
 * لحذف استراحة احذف سطرها (ولو حذفتهم كلهم اترك المصفوفة فاضية []).
 */
export const BREAKS = [
  { beforePeriod: 5, start: '12:00', end: '13:00' },
  { beforePeriod: 7, start: '15:00', end: '16:00' },
];

export const COURSE_COLORS = [
  '#059669', // Emerald
  '#0284c7', // Sky Blue
  '#312e81', // Indigo Dark
  '#7c3aed', // Violet
  '#ef4444', // Red
  '#7f1d1d', // Maroon
  '#64748b', // Slate
  '#d97706', // Amber
  '#0d9488', // Teal
  '#be185d', // Pink
];

/**
 * بيانات تجريبية وهمية للعرض فقط.
 * تُحذف تلقائياً عند أول استيراد حقيقي من بوابة الجامعة.
 */
export const INITIAL_ENROLLED_SECTIONS = [
  {
    id: 'demo-1',
    code: 'DEMO 101',
    name: 'مقرر تجريبي (أ)',
    crn: '10001',
    hours: 3,
    color: '#0d9488',
    instructor: 'د. مثال',
    blocks: [
      { day: 'sun', startPeriod: 1, endPeriod: 2, type: 'نظري' },
      { day: 'wed', startPeriod: 1, endPeriod: 1, type: 'نظري' },
    ],
  },
  {
    id: 'demo-2',
    code: 'DEMO 102',
    name: 'مقرر تجريبي (ب)',
    crn: '10002',
    hours: 2,
    color: '#0284c7',
    instructor: 'د. مثال',
    blocks: [{ day: 'tue', startPeriod: 1, endPeriod: 2, type: 'نظري' }],
  },
  {
    id: 'demo-3',
    code: 'DEMO 103',
    name: 'مقرر تجريبي (ج)',
    crn: '10003',
    hours: 3,
    color: '#7c3aed',
    instructor: 'د. مثال',
    blocks: [
      { day: 'mon', startPeriod: 3, endPeriod: 4, type: 'نظري' },
      { day: 'thu', startPeriod: 6, endPeriod: 7, type: 'عملي' },
    ],
  },
];

export const SAMPLE_CATALOG = [
  ...INITIAL_ENROLLED_SECTIONS,
  {
    id: 'demo-4',
    code: 'DEMO 201',
    name: 'مقرر متاح (د)',
    crn: '20001',
    hours: 3,
    color: '#d97706',
    instructor: 'د. مثال',
    blocks: [
      { day: 'sun', startPeriod: 5, endPeriod: 6, type: 'نظري' },
      { day: 'thu', startPeriod: 2, endPeriod: 3, type: 'عملي' },
    ],
  },
  {
    id: 'demo-5',
    code: 'DEMO 202',
    name: 'مقرر متعارض (هـ)',
    crn: '20002',
    hours: 3,
    color: '#be185d',
    instructor: 'د. مثال',
    blocks: [{ day: 'mon', startPeriod: 3, endPeriod: 4, type: 'نظري' }], // يتعارض عمداً مع المقرر (ج)
  },
  {
    id: 'demo-6',
    code: 'DEMO 203',
    name: 'مقرر مغلق (و)',
    crn: '20003',
    hours: 3,
    color: '#dc2626',
    closed: true,
    instructor: 'د. مثال',
    blocks: [
      { day: 'sun', startPeriod: 3, endPeriod: 4, type: 'نظري' },
      { day: 'thu', startPeriod: 1, endPeriod: 1, type: 'عملي' },
    ],
  },
  {
    id: 'demo-7',
    code: 'DEMO 204',
    name: 'مقرر متاح (ز)',
    crn: '20004',
    hours: 2,
    color: '#059669',
    instructor: 'د. مثال',
    blocks: [{ day: 'wed', startPeriod: 9, endPeriod: 10, type: 'نظري' }],
  },
];
