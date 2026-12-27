// Normalises raw Edukom payloads for the UI; JS port of kompas/normalize.py.

const GRADE_WORDS = [
  [5, ['одличан', 'odličan', 'odlican', 'excellent']],
  [4, ['врлодобар', 'врло добар', 'vrlodobar', 'vrlo dobar', 'very good']],
  [3, ['добар', 'dobar', 'good']],
  [2, ['довољан', 'dovoljan', 'sufficient']],
  [1, ['недовољан', 'nedovoljan', 'insufficient']],
];

export function ciGet(obj, ...names) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(obj, name) && obj[name] !== null && obj[name] !== undefined) return obj[name];
  }
  const lowered = {};
  for (const k of Object.keys(obj)) lowered[String(k).toLowerCase()] = obj[k];
  for (const name of names) {
    const val = lowered[String(name).toLowerCase()];
    if (val !== null && val !== undefined) return val;
  }
  return null;
}

export function asList(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    for (const key of ['data', 'items', 'value', 'results', 'grades']) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  return [];
}

export function asDict(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (Array.isArray(value) && value.length && value[0] && typeof value[0] === 'object' && !Array.isArray(value[0])) return value[0];
  return {};
}

export function asInt(value, def = 0) {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string') {
    const m = /-?\d+/.exec(value);
    if (m) {
      const n = parseInt(m[0], 10);
      if (Number.isFinite(n)) return n;
    }
  }
  return def;
}

export function asFloat(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = parseFloat(value.trim().replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function text(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  return String(value).trim();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '-', hellip: '…' };

function decodeEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
    try {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      const v = ENTITIES[code.toLowerCase()];
      return v !== undefined ? v : m;
    } catch (e) { return m; }
  });
}

export function stripHtml(value) {
  let raw = text(value);
  if (!raw) return '';
  raw = raw.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  raw = raw.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n');
  raw = raw.replace(/<[^>]+>/g, '');
  raw = decodeEntities(raw).replace(/\u00a0/g, ' ');
  raw = raw.replace(/<[^>]+>/g, '');
  raw = decodeEntities(raw).replace(/\u00a0/g, ' ');
  raw = raw.replace(/[ \t\r\f\v]+/g, ' ');
  raw = raw.replace(/\n\s*\n+/g, '\n\n');
  return raw.trim();
}

export function gradeNumeric(value) {
  if (typeof value === 'number' && Number.isFinite(value) && !Number.isNaN(value)) {
    const n = Math.trunc(value);
    return n >= 1 && n <= 5 ? n : null;
  }
  const s = text(value).toLowerCase();
  if (!s) return null;
  let m = /\(([1-5])\)/.exec(s);
  if (m) return parseInt(m[1], 10);
  m = /\b([1-5])\b/.exec(s);
  if (m) return parseInt(m[1], 10);
  for (const [num, words] of GRADE_WORDS) {
    if (words.some((w) => s.includes(w))) return num;
  }
  return null;
}

export function gradeLabel(numeric, fallback = '') {
  if (fallback) return fallback;
  return ({ 5: 'odličan (5)', 4: 'vrlo dobar (4)', 3: 'dobar (3)', 2: 'dovoljan (2)', 1: 'nedovoljan (1)' })[numeric || 0] || '-';
}

function pad2(v) { return String(v).padStart(2, '0'); }

// Parses .NET-style timestamps as local wall-clock time.
export function parseParts(value) {
  const s = text(value);
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?/.exec(s);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/.exec(s);
  if (m) return { y: +m[3], mo: +m[2], d: +m[1], h: 0, mi: 0, s: 0 };
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() };
  return null;
}

export function isoDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const s = text(value);
  if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const p = parseParts(s);
  return p ? `${p.y}-${pad2(p.mo)}-${pad2(p.d)}` : '';
}

export function isoClean(value) {
  const s = text(value);
  if (!s) return '';
  const p = parseParts(s);
  if (!p) return s;
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)}T${pad2(p.h)}:${pad2(p.mi)}:${pad2(p.s)}`;
}

export function timeHm(value) {
  const s = text(value);
  if (!s) return '';
  let m = /T(\d{2}):(\d{2})/.exec(s);
  if (m) return `${m[1]}:${m[2]}`;
  m = /(\d{1,2}):(\d{2})/.exec(s);
  if (m) return `${pad2(parseInt(m[1], 10))}:${m[2]}`;
  return '';
}

function toDateLocal(value) {
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const s = text(value);
  if (s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    const p = parseParts(s);
    if (p) return new Date(p.y, p.mo - 1, p.d);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function dateLocalStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function addDays(value, days) {
  const d = value instanceof Date ? new Date(value.getFullYear(), value.getMonth(), value.getDate()) : toDateLocal(value);
  d.setDate(d.getDate() + days);
  return d;
}

export function mondayOf(value) {
  const d = toDateLocal(value);
  const wd = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - wd);
  return d;
}

// Account
export function normalizeProfile(raw) {
  const d = asDict(raw);
  const first = text(ciGet(d, 'firstName', 'first_name'));
  const last = text(ciGet(d, 'lastName', 'last_name'));
  let full = [first, last].filter(Boolean).join(' ').trim();
  if (!full) full = text(ciGet(d, 'fullName', 'full_name', 'name')) || text(ciGet(d, 'userName', 'email'));
  const picture = text(ciGet(d, 'picture', 'photo', 'avatar'));
  const roleNames = asList(ciGet(d, 'roleNames', 'roles')).map(text).filter(Boolean);
  const email = text(ciGet(d, 'email', 'mail', 'userName'));
  return {
    id: text(ciGet(d, 'id', 'userId')),
    firstName: first,
    lastName: last,
    fullName: full,
    email,
    userName: text(ciGet(d, 'userName', 'username')),
    picture,
    roles: roleNames,
    active: ciGet(d, 'active') == null ? true : !!ciGet(d, 'active'),
  };
}

export function normalizeSettings(raw) {
  const d = asDict(raw);
  return {
    lastSelectedRole: text(ciGet(d, 'lastSelectedRole')),
    lastSelectedSchoolYearId: asInt(ciGet(d, 'lastSelectedSchoolYearId'), 0),
    lastSelectedSchoolId: asInt(ciGet(d, 'lastSelectedSchoolId'), 0),
    lastSelectedStudentRegisterBookId: asInt(ciGet(d, 'lastSelectedStudentRegisterBookId'), 0),
    lastSelectedTeacherRegisterBookId: asInt(ciGet(d, 'lastSelectedTeacherRegisterBookId'), 0),
  };
}

const CLASS_ORDINALS = { 1: 'Prvi', 2: 'Drugi', 3: 'Treći', 4: 'Četvrti' };

export function normalizeHeader(raw, claims = {}, settings = {}) {
  claims = claims || {};
  settings = settings || {};
  let roles = asList(raw);
  if (!roles.length && raw && typeof raw === 'object' && !Array.isArray(raw)) {
    roles = asList(ciGet(raw, 'data'));
    if (!roles.length) roles = [raw];
  }
  const entries = roles.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
  const wantedRole = text(claims.selectedRole) || text(settings.lastSelectedRole) || 'Student';
  const roleEntry = entries.find((r) => text(ciGet(r, 'role')) === wantedRole) || entries[0] || {};
  const years = asList(ciGet(roleEntry, 'schoolYears', 'school_years')).filter((y) => y && typeof y === 'object' && !Array.isArray(y));
  const wantedYear = asInt(claims.selectedSchoolYearId, 0) || asInt(settings.lastSelectedSchoolYearId, 0);
  let year = wantedYear ? years.find((y) => asInt(ciGet(y, 'id')) === wantedYear) : null;
  if (!year) year = years.find((y) => Boolean(ciGet(y, 'isActivated'))) || years[0] || {};
  const schools = asList(ciGet(year, 'schools', 'school')).filter((s) => s && typeof s === 'object' && !Array.isArray(s));
  const wantedSchool = asInt(claims.selectedSchoolId, 0) || asInt(settings.lastSelectedSchoolId, 0);
  const wantedBook = asInt(claims.selectedStudentRegisterBookId, 0) || asInt(settings.lastSelectedStudentRegisterBookId, 0);
  let school = null;
  if (wantedBook) school = schools.find((s) => asInt(ciGet(s, 'studentRegisterBookId')) === wantedBook) || null;
  if (!school && wantedSchool) school = schools.find((s) => asInt(ciGet(s, 'id', 'schoolId')) === wantedSchool) || null;
  if (!school) school = schools[0] || {};
  let profession = ciGet(school, 'profession', 'professionName');
  if (profession && typeof profession === 'object') profession = ciGet(profession, 'name', 'title');
  profession = stripProfessionYear(profession);
  const schoolName = text(ciGet(school, 'name', 'schoolName')) || text(ciGet(school, 'school', 'name'));
  const classCodeRaw = ciGet(school, 'classLevelTranslateCode', 'classLevel', 'classLevelName', 'classLevelCode');
  const classCode = text(classCodeRaw);
  const codeNum = asInt(classCode, 0);
  const repetitions = asInt(ciGet(school, 'numberOfRepetitions', 'repetitions'), 0);
  const explicitClass = text(ciGet(school, 'classLevelName', 'classLabel', 'className'));
  let classLevel = '';
  if (explicitClass && !/^\d+$/.test(explicitClass)) classLevel = explicitClass;
  else if (CLASS_ORDINALS[codeNum]) classLevel = `${CLASS_ORDINALS[codeNum]} razred`;
  else if (classCode) classLevel = `Razred ${classCode}`;
  const attempt = repetitions ? `${repetitions}. put` : '';
  const classLabel = classLevel + (attempt ? ` (${attempt})` : '');
  const yearsOut = years.map((y) => ({
    id: asInt(ciGet(y, 'id')),
    name: text(ciGet(y, 'name')),
    isActivated: Boolean(ciGet(y, 'isActivated')),
    isLocked: Boolean(ciGet(y, 'isLocked')),
    startDate: text(ciGet(y, 'startDate')),
    endDate: text(ciGet(y, 'endDate')),
  }));
  return {
    role: text(ciGet(roleEntry, 'role')) || wantedRole,
    yearId: asInt(ciGet(year, 'id')),
    yearName: text(ciGet(year, 'name')),
    yearStart: text(ciGet(year, 'startDate')),
    yearEnd: text(ciGet(year, 'endDate')),
    isActivated: ciGet(year, 'isActivated') == null ? true : Boolean(ciGet(year, 'isActivated')),
    isLocked: Boolean(ciGet(year, 'isLocked')),
    years: yearsOut,
    schoolId: asInt(ciGet(school, 'id', 'schoolId')),
    schoolName,
    profession,
    classLevelCode: classCode,
    classLevel,
    repetitions,
    attempt,
    classLabel,
    registerBookId: asInt(ciGet(school, 'studentRegisterBookId', 'registerBookId')),
  };
}

// Grades
function normalizeGradeItem(item, semesterHint = null) {
  let label = '';
  let numeric = null;
  let semester = semesterHint || 1;
  let extra = { id: null, assessmentType: '', date: '', note: '' };
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    label = text(ciGet(item, 'displayGrade', 'gradeValueName', 'valueName', 'label', 'gradeValue', 'name'));
    numeric = gradeNumeric(ciGet(item, 'gradeValue', 'value', 'grade', 'numericValue'));
    if (numeric === null) numeric = gradeNumeric(label);
    semester = asInt(ciGet(item, 'semesterTypeId', 'semester', 'semesterType'), semesterHint || 1);
    extra = {
      id: ciGet(item, 'id', 'gradeId'),
      assessmentType: text(ciGet(item, 'assesmentTypeName', 'assessmentTypeName', 'assessmentType')),
      date: isoClean(ciGet(item, 'createdAt', 'gradeDate', 'date')),
      note: text(ciGet(item, 'note', 'comment')),
    };
  } else {
    label = text(item);
    numeric = gradeNumeric(label);
    semester = semesterHint || 1;
  }
  if (!label && numeric === null) return null;
  return {
    label: gradeLabel(numeric, label),
    value: numeric,
    semester: semester === 2 ? 2 : 1,
    ...extra,
  };
}

function mean(values) {
  const vals = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!vals.length) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
}

function roundHalfUpGrade(values) {
  const vals = values.map((v) => Math.trunc(Number(v))).filter((v) => Number.isFinite(v) && v >= 1 && v <= 5);
  if (!vals.length) return null;
  const n = vals.length;
  const total = vals.reduce((a, b) => a + b, 0);
  const rounded = Math.floor((2 * total + n) / (2 * n));
  return Math.max(1, Math.min(5, rounded));
}

export function normalizeGrades(raw) {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { grades: asList(raw) };
  const coursesRaw = asList(ciGet(d, 'grades', 'courses', 'studentCourseGrades'));
  const courses = [];
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalGrades = 0;
  for (const c of coursesRaw) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    let name = text(ciGet(c, 'courseName', 'name', 'course'));
    if (!name) {
      const nested = ciGet(c, 'course');
      if (nested && typeof nested === 'object') name = text(ciGet(nested, 'name'));
    }
    const grades = [];
    for (const g of asList(ciGet(c, 'grades', 'gradeList'))) {
      const gd = normalizeGradeItem(g);
      if (gd) grades.push(gd);
    }
    const finals = [];
    for (const g of asList(ciGet(c, 'finalGrades', 'finalGradeList', 'closingGrades'))) {
      const gd = normalizeGradeItem(g);
      if (gd) finals.push(gd);
    }
    const values = grades.map((g) => g.value).filter(Boolean);
    const finalValues = finals.map((g) => g.value).filter(Boolean);
    for (const v of values) distribution[v] = (distribution[v] || 0) + 1;
    totalGrades += values.length;
    const roundedGrade = roundHalfUpGrade(values);
    const apiFinal = finalValues.length ? finalValues[finalValues.length - 1] : null;
    const effectiveFinal = apiFinal !== null ? apiFinal : roundedGrade;
    courses.push({
      id: asInt(ciGet(c, 'courseId', 'id')),
      electiveCourseId: ciGet(c, 'electiveCourseId'),
      name,
      required: ciGet(c, 'isRequired', 'required') == null ? true : Boolean(ciGet(c, 'isRequired', 'required')),
      grades,
      finalGrades: finals,
      average: mean(values),
      roundedGrade,
      finalGrade: effectiveFinal,
      finalFromApi: apiFinal !== null,
      finalAverage: mean(finalValues),
      gradeCount: values.length,
    });
  }
  const classFinal = [];
  for (const gf of asList(ciGet(d, 'classFinalGrades', 'finalClassGrades'))) {
    const gd = normalizeGradeItem(gf);
    if (gd) {
      gd.avgValue = asFloat(ciGet(gf, 'avgValue', 'average'));
      classFinal.push(gd);
    }
  }
  const courseAverages = courses.map((c) => c.average).filter((v) => v !== null);
  const finalValuesAll = [];
  for (const c of courses) for (const f of c.finalGrades) if (f.value) finalValuesAll.push(f.value);
  const subjectFinals = courses.map((c) => c.finalGrade).filter((v) => v !== null && v !== undefined);
  const roundedSum = subjectFinals.reduce((a, b) => a + b, 0);
  const roundedCount = subjectFinals.length;
  return {
    courses,
    classFinalGrades: classFinal,
    canDownloadCertificate: Boolean(ciGet(d, 'canDownloadCertificate')),
    overallAverage: mean(subjectFinals),
    overallRounded: roundHalfUpGrade(subjectFinals),
    roundedSum,
    roundedCount,
    courseAverage: mean(courseAverages),
    finalAverage: mean(finalValuesAll),
    totalGrades,
    courseCount: courses.length,
    distribution: Object.fromEntries(Object.entries(distribution).map(([k, v]) => [String(k), v])),
    hasData: courses.length > 0,
  };
}

export function normalizeRecentGrades(raw) {
  const items = [];
  for (const g of asList(raw)) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) continue;
    const label = text(ciGet(g, 'gradeValueName', 'displayGrade', 'gradeValue', 'valueName'));
    let value = gradeNumeric(ciGet(g, 'gradeValue', 'value', 'numericValue'));
    if (value === null) value = gradeNumeric(label);
    let course = text(ciGet(g, 'course', 'courseName'));
    if (!course) {
      const nested = ciGet(g, 'course');
      if (nested && typeof nested === 'object') course = text(ciGet(nested, 'name'));
    }
    let date = isoClean(ciGet(g, 'createdAt', 'gradeDate', 'date'));
    if (!date) date = isoClean(ciGet(g, 'gradeDate'));
    items.push({
      course: course || '-',
      label: gradeLabel(value, label),
      value,
      assessmentType: text(ciGet(g, 'assesmentTypeName', 'assessmentTypeName', 'assessmentType')),
      date,
      teacher: text(ciGet(g, 'requestPersonName', 'teacherFullName', 'teacher')),
      approvalType: text(ciGet(g, 'gradeApprovalTypeName', 'gradeApprovalType')),
    });
  }
  items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return items;
}

// Absences
export function normalizeAbsencesStats(raw) {
  const d = asDict(raw);
  const justified = asInt(ciGet(d, 'justified', 'opravdani'), 0);
  const unjustified = asInt(ciGet(d, 'unjustified', 'neopravdani'), 0);
  const nonJustified = asInt(ciGet(d, 'nonJustified', 'nonjustified', 'nepravdani'), 0);
  return {
    behaviour: text(ciGet(d, 'behaviour', 'behavior', 'vladanje')),
    justified,
    unjustified,
    nonJustified,
    total: justified + unjustified + nonJustified,
  };
}

export function normalizeAbsencesRecent(raw) {
  const items = [];
  for (const a of asList(raw)) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
    items.push({
      course: text(ciGet(a, 'course', 'courseName')) || '-',
      type: text(ciGet(a, 'type', 'absenceTypeName', 'typeName', 'description')),
      date: isoClean(ciGet(a, 'createdAt', 'date', 'startDate')),
    });
  }
  items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return items;
}

const JUSTIFICATION_LABELS = {
  1: ['unjustified', 'Neopravdano'],
  2: ['justified', 'Roditelj'],
  3: ['justified', 'Ljekarsko'],
  4: ['justified', 'Odeljenjski starješina'],
  5: ['justified', 'Direktor'],
  6: ['justified', 'Nastavničko vijeće'],
  7: ['nonjustified', 'Nepravdano'],
  8: ['justified', 'Ostali razlozi'],
};

export function normalizeAbsenceCalendar(raw) {
  const items = [];
  for (const a of asList(raw)) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
    const startDate = isoDate(ciGet(a, 'startDate', 'date', 'startTime'));
    const endDate = isoDate(ciGet(a, 'endDate')) || startDate;
    const jid = asInt(ciGet(a, 'justificationTypeId', 'statusId', 'typeId'), 0);
    const [status, statusLabel] = JUSTIFICATION_LABELS[jid] || ['justified', 'Opravdano'];
    let hour = ciGet(a, 'scheduleClassHour', 'classOrder', 'order');
    if (hour && typeof hour === 'object') hour = ciGet(hour, 'orderNumber', 'name');
    items.push({
      date: startDate,
      endDate,
      startTime: timeHm(ciGet(a, 'startTime')),
      endTime: timeHm(ciGet(a, 'endTime')),
      course: text(ciGet(a, 'courseName', 'course', 'title')) || '-',
      order: hour !== null && hour !== undefined ? asInt(hour, 0) : 0,
      justificationTypeId: jid,
      status,
      statusLabel,
      note: text(ciGet(a, 'note', 'comment')),
    });
  }
  items.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.startTime || '').localeCompare(String(b.startTime || '')) || (a.order || 0) - (b.order || 0));
  return items;
}

// Schedule
const CLASS_STATUS = { 1: 'held', 2: 'not_held', 3: 'not_recorded' };
function classStatus(value) { return CLASS_STATUS[asInt(value, 0)] || 'unknown'; }

function scheduleItemFromFlat(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const nested = ciGet(item, 'groupCourse');
  let course = '';
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    const c = ciGet(nested, 'course');
    course = c && typeof c === 'object' ? text(ciGet(c, 'name')) : text(ciGet(nested, 'name'));
  }
  course = course || text(ciGet(item, 'courseName', 'title', 'course', 'name'));
  const start = isoClean(ciGet(item, 'startTime', 'classStartTime', 'from'));
  const end = isoClean(ciGet(item, 'endTime', 'classEndTime', 'to'));
  const day = isoDate(ciGet(item, 'date', 'classDate')) || isoDate(start);
  if (!course && !start) return null;
  let room = ciGet(item, 'classRoom', 'room');
  if (room && typeof room === 'object') room = ciGet(room, 'name', 'code');
  let group = ciGet(item, 'group');
  if (group && typeof group === 'object') group = ciGet(group, 'name');
  let teacher = ciGet(item, 'teacherFullName', 'teacher');
  if (teacher && typeof teacher === 'object') teacher = ciGet(teacher, 'fullName', 'name');
  return {
    id: ciGet(item, 'groupCourseScheduleId', 'id', 'groupCourseScheduleIds'),
    groupCourseId: ciGet(item, 'groupCourseId'),
    course: course || '-',
    group: text(group || ciGet(item, 'groupName')),
    teacher: text(teacher),
    room: text(room),
    start,
    end,
    date: day,
    order: asInt(ciGet(item, 'orderNumber', 'order', 'classOrder'), 0),
    statusId: asInt(ciGet(item, 'classStatusId', 'statusId'), 0),
    status: classStatus(ciGet(item, 'classStatusId', 'statusId')),
    note: text(ciGet(item, 'note', 'classNote')),
    type: text(ciGet(item, 'classType', 'classTitle', 'teachingTypeName')),
  };
}

export function normalizeScheduleWeek(raw, weekStart = null) {
  const ws = mondayOf(weekStart || new Date());
  const wsStr = dateLocalStr(ws);
  const wsEnd = dateLocalStr(addDays(ws, 6));
  const items = [];
  for (const row of asList(raw)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const days = asList(ciGet(row, 'classesPerDay', 'days'));
    if (days.length) {
      const shiftOrder = asInt(ciGet(row, 'orderNumber', 'shiftOrder'), 0);
      for (const day of days) {
        if (!day || typeof day !== 'object') continue;
        const dayIndex = asInt(ciGet(day, 'dayInWeek'), 0);
        for (const cls of asList(ciGet(day, 'classesInSameTime', 'classes', 'items'))) {
          if (!cls || typeof cls !== 'object') continue;
          const built = scheduleItemFromFlat(cls);
          if (!built) continue;
          if (!built.order) built.order = shiftOrder;
          const rawDate = isoDate(ciGet(cls, 'date', 'classDate'));
          let target = '';
          if (rawDate && rawDate >= wsStr && rawDate <= wsEnd) target = rawDate;
          else if (dayIndex >= 1 && dayIndex <= 7) target = dateLocalStr(addDays(ws, dayIndex - 1));
          else if (rawDate) target = rawDate;
          if (target) {
            const tStart = timeHm(ciGet(cls, 'startTime')) || built.start.slice(11, 16);
            const tEnd = timeHm(ciGet(cls, 'endTime')) || built.end.slice(11, 16);
            built.date = target;
            if (tStart) built.start = `${target}T${tStart}:00`;
            if (tEnd) built.end = `${target}T${tEnd}:00`;
          }
          items.push(built);
        }
      }
    } else {
      const built = scheduleItemFromFlat(row);
      if (built) items.push(built);
    }
  }
  items.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.start || '').localeCompare(String(b.start || '')) || (a.order || 0) - (b.order || 0));
  const byDate = {};
  for (const it of items) {
    if (!it.date) continue;
    (byDate[it.date] = byDate[it.date] || []).push(it);
  }
  const daysOut = Object.keys(byDate).sort().map((date) => ({ date, items: byDate[date] }));
  return { weekStart: wsStr, weekEnd: dateLocalStr(addDays(ws, 5)), days: daysOut, items, hasData: items.length > 0 };
}

export function normalizeScheduleToday(raw) {
  const items = [];
  for (const row of asList(raw)) {
    const built = row && typeof row === 'object' ? scheduleItemFromFlat(row) : null;
    if (built) items.push(built);
  }
  items.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.start || '').localeCompare(String(b.start || '')) || (a.order || 0) - (b.order || 0));
  return items;
}

// Exams
export function normalizeExams(raw) {
  const items = [];
  let i = 0;
  for (const e of asList(raw)) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) { i++; continue; }
    const date = isoClean(ciGet(e, 'date', 'startTime', 'classStartTime'));
    const course = text(ciGet(e, 'course', 'courseName', 'title', 'name'));
    items.push({
      id: ciGet(e, 'id') || `exam-${i}`,
      name: text(ciGet(e, 'name', 'title')),
      course: course || '-',
      type: text(ciGet(e, 'assessmentTypeName', 'assessmentType', 'type', 'typeName')),
      date,
      day: isoDate(date),
      start: isoClean(ciGet(e, 'classStartTime', 'startTime')) || date,
      end: isoClean(ciGet(e, 'classEndTime', 'endTime')),
      order: asInt(ciGet(e, 'classOrder', 'orderNumber', 'order'), 0),
      group: text(ciGet(e, 'groupName', 'group', 'className')),
      teacher: text(ciGet(e, 'teacher', 'teacherFullName', 'teacherName')),
      description: text(ciGet(e, 'description', 'descri', 'note')),
    });
    i++;
  }
  items.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.order || 0) - (b.order || 0));
  return items;
}

// Announcements, literature and activities
function normalizeAttachments(raw) {
  const out = [];
  for (const a of asList(raw)) {
    if (typeof a === 'string') {
      if (a.trim()) {
        const path = a.trim().replace(/\/+$/, '').split('/');
        out.push({ name: path[path.length - 1] || 'Prilog', url: a.trim() });
      }
    } else if (a && typeof a === 'object' && !Array.isArray(a)) {
      const url = text(ciGet(a, 'url', 'filePath', 'link', 'path', 'fileUrl'));
      const name = text(ciGet(a, 'name', 'fileName', 'title')) || (url ? url.replace(/\/+$/, '').split('/').pop() : 'Prilog');
      if (url) out.push({ name, url });
    }
  }
  return out;
}

export function normalizeAnnouncements(raw) {
  let rows = [];
  let more = false;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    rows = asList(ciGet(raw, 'data', 'items')) || [];
    more = Boolean(ciGet(raw, 'moreData'));
  } else {
    rows = asList(raw);
  }
  const items = [];
  let i = 0;
  for (const a of rows) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) { i++; continue; }
    const content = text(ciGet(a, 'content', 'contextCyrillic', 'contextLatin', 'context', 'text', 'body', 'description'));
    const title = text(ciGet(a, 'title', 'titleCyrillic', 'titleLatin', 'name', 'subject')) || 'Obavještenje';
    let school = ciGet(a, 'school');
    if (school && typeof school === 'object') school = ciGet(school, 'name');
    const attachments = normalizeAttachments(ciGet(a, 'attachments', 'files', 'announcementAttachments', 'announcementDocuments'));
    items.push({
      id: ciGet(a, 'id', 'announcementId') || `ann-${i}`,
      title,
      titleLatin: text(ciGet(a, 'titleLatin')),
      titleCyrillic: text(ciGet(a, 'titleCyrillic')),
      content,
      contentText: stripHtml(content),
      contentLatin: stripHtml(ciGet(a, 'contextLatin')),
      contentCyrillic: stripHtml(ciGet(a, 'contextCyrillic')),
      createdAt: isoClean(ciGet(a, 'createdAt', 'date', 'publishedAt', 'createdDate')),
      author: text(ciGet(a, 'author', 'createdByFullName', 'createdBy', 'authorName', 'createdByName')),
      schoolName: text(school || ciGet(a, 'schoolName')),
      category: text(ciGet(a, 'category')),
      isActive: ciGet(a, 'isActive', 'active') == null ? true : Boolean(ciGet(a, 'isActive', 'active')),
      attachments,
    });
    i++;
  }
  items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { items, moreData: more };
}

export function normalizeLiterature(raw) {
  const items = [];
  let i = 0;
  for (const l of asList(raw)) {
    if (typeof l === 'string') {
      items.push({ id: `lit-${i}`, title: l, link: '', course: '', author: '', type: '' });
      i++; continue;
    }
    if (!l || typeof l !== 'object' || Array.isArray(l)) { i++; continue; }
    const link = text(ciGet(l, 'literatureLink', 'link', 'url', 'filePath', 'fileUrl', 'path'));
    let course = ciGet(l, 'course', 'courseName');
    if (course && typeof course === 'object') course = ciGet(course, 'name');
    const title = text(ciGet(l, 'liteartureName', 'literatureName', 'name', 'title', 'fileName')) || (link ? link.replace(/\/+$/, '').split('/').pop() : 'Literatura');
    items.push({
      id: ciGet(l, 'id') || `lit-${i}`,
      title,
      link,
      course: text(course),
      author: text(ciGet(l, 'author', 'writer', 'authorName')),
      type: text(ciGet(l, 'type', 'fileType', 'extension')),
    });
    i++;
  }
  items.sort((a, b) => String(a.course || '').localeCompare(String(b.course || '')) || String(a.title || '').localeCompare(String(b.title || '')));
  return items;
}

export function normalizeActivities(raw) {
  const items = [];
  let i = 0;
  for (const a of asList(raw)) {
    if (typeof a === 'string') {
      items.push({ id: `act-${i}`, name: a, teacher: '', when: '', where: '', type: '' });
      i++; continue;
    }
    if (!a || typeof a !== 'object' || Array.isArray(a)) { i++; continue; }
    const groupCourse = ciGet(a, 'groupCourse');
    const gcDict = groupCourse && typeof groupCourse === 'object' ? groupCourse : {};
    let course = ciGet(a, 'course', 'courseName') || ciGet(gcDict, 'course');
    if (course && typeof course === 'object') course = ciGet(course, 'name');
    const name = text(ciGet(a, 'courseName', 'name', 'title', 'activityName', 'sectionName') || course || ciGet(gcDict, 'name'));
    let teacher = ciGet(a, 'teacherFullName', 'teacher', 'professor', 'mentor', 'teacherName');
    if (teacher && typeof teacher === 'object') teacher = ciGet(teacher, 'fullName', 'name');
    let when = text(ciGet(a, 'schedule', 'time', 'term', 'scheduleText', 'termName', 'day'));
    if (!when) {
      const day = text(ciGet(a, 'dayInWeekName', 'dayName', 'dayInWeek'));
      const st = timeHm(ciGet(a, 'startTime', 'from'));
      const en = timeHm(ciGet(a, 'endTime', 'to'));
      if (day || st) when = [day, st ? `${st} - ${en}`.replace(/[ -]+$/, '') : ''].filter(Boolean).join(' ');
    }
    let room = ciGet(a, 'room', 'classRoom', 'place', 'location', 'roomName');
    if (room && typeof room === 'object') room = ciGet(room, 'name', 'code');
    if (!when) when = text(ciGet(a, 'scheduleDescription', 'description'));
    items.push({
      id: ciGet(a, 'id') || `act-${i}`,
      name: name || 'Aktivnost',
      teacher: text(teacher),
      when,
      where: text(room),
      type: text(ciGet(a, 'groupCourseTypeName', 'category', 'type', 'sectionName')),
    });
    i++;
  }
  return items;
}

export function normalizeEvents(raw) {
  const items = [];
  const seen = new Set();
  let i = 0;
  for (const e of asList(raw)) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) { i++; continue; }
    let name = text(ciGet(e, 'name', 'title'));
    const start = isoClean(ciGet(e, 'startTime', 'start', 'dateFrom'));
    const end = isoClean(ciGet(e, 'endTime', 'end', 'dateTo'));
    const category = asInt(ciGet(e, 'category', 'categoryId', 'type'), 0);
    if (name.toLowerCase().includes('{{classabsence')) { i++; continue; }
    name = name.replace(/\{\{[^}]+\}\}/g, '').trim().replace(/^[ ,;-]+|[ ,;-]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    const key = JSON.stringify([name, start, end]);
    if (seen.has(key) || (!name && !start)) { i++; continue; }
    seen.add(key);
    items.push({
      id: ciGet(e, 'id') || `ev-${i}`,
      name: name || 'Događaj',
      description: text(ciGet(e, 'description')),
      start,
      end,
      startDate: isoDate(start),
      endDate: isoDate(end) || isoDate(start),
      category,
    });
    i++;
  }
  items.sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')) || String(a.name || '').localeCompare(String(b.name || '')));
  return items;
}

// Messages and notifications
export function normalizeConversations(raw) {
  const items = [];
  for (const c of asList(raw)) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const lm = ciGet(c, 'lastMessage');
    const lmD = lm && typeof lm === 'object' && !Array.isArray(lm) ? lm : null;
    items.push({
      conversationId: ciGet(c, 'conversationId', 'id'),
      userConversationId: ciGet(c, 'userConversationId'),
      name: text(ciGet(c, 'name', 'title', 'conversationName')) || 'Razgovor',
      roles: asList(ciGet(c, 'roles')).map(text).filter(Boolean),
      type: asInt(ciGet(c, 'conversationType'), 1),
      lastMessage: lmD ? {
        content: text(ciGet(lmD, 'content', 'text')),
        sentAt: isoClean(ciGet(lmD, 'sentAt', 'date', 'createdAt')),
        senderId: text(ciGet(lmD, 'senderId', 'sender')),
        messageType: asInt(ciGet(lmD, 'messageType'), 1),
      } : null,
      unread: Boolean(ciGet(c, 'hasUnreadedMessages', 'hasUnreadMessages', 'unread')),
      userId: text(ciGet(c, 'userId')),
      picture: text(ciGet(c, 'picture', 'photo', 'avatar')),
    });
  }
  return items;
}

export function normalizeUnread(raw) {
  const items = [];
  for (const u of asList(raw)) {
    if (!u || typeof u !== 'object' || Array.isArray(u)) continue;
    items.push({
      conversationId: ciGet(u, 'conversationId', 'id'),
      count: asInt(ciGet(u, 'numberOfUnreadMessages', 'count', 'unread'), 0),
    });
  }
  return items;
}

export function normalizeThread(raw, myId = null) {
  let rows = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) rows = asList(raw);
  const items = [];
  let i = 0;
  for (const m of asList(rows)) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) { i++; continue; }
    const senderId = text(ciGet(m, 'senderId', 'senderUserId', 'userId'));
    const messageType = asInt(ciGet(m, 'messageType'), 1);
    let rawContent = text(ciGet(m, 'content', 'text'));
    let fileUrl = '';
    if (messageType === 2 && (rawContent.startsWith('/') || rawContent.toLowerCase().startsWith('http'))) {
      fileUrl = rawContent;
      rawContent = '';
    }
    items.push({
      id: ciGet(m, 'messageId', 'id') || `msg-${i}`,
      content: rawContent,
      sentAt: isoClean(ciGet(m, 'sentAt', 'date', 'createdAt')),
      sender: text(ciGet(m, 'sender', 'senderName')),
      senderId,
      mine: Boolean(myId && senderId === String(myId)),
      messageType,
      fileName: text(ciGet(m, 'fileName', 'attachmentName')),
      fileUrl,
      canManipulate: Boolean(ciGet(m, 'canManipuate', 'canManipulate')),
      picture: text(ciGet(m, 'picture')),
    });
    i++;
  }
  items.sort((a, b) => String(a.sentAt || '').localeCompare(String(b.sentAt || '')) || String(a.id || '').localeCompare(String(b.id || '')));
  return items;
}

function helpAttachments(raw) {
  const out = [];
  for (const a of asList(raw)) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
    const name = text(ciGet(a, 'name', 'fileName', 'attachmentName', 'originalFileName')) || 'attachment';
    const url = text(ciGet(a, 'url', 'fileUrl', 'path', 'filePath', 'attachmentUrl', 'fileDownloadUrl'));
    out.push({ name, url });
  }
  return out;
}

export function normalizeHelpFaq(raw) {
  let rows = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) rows = ciGet(raw, 'data', 'items', 'questions');
  const items = [];
  let i = 0;
  for (const q of asList(rows)) {
    if (!q || typeof q !== 'object' || Array.isArray(q)) { i++; continue; }
    const qid = ciGet(q, 'id');
    items.push({
      id: qid !== null ? qid : `q-${i}`,
      question: text(ciGet(q, 'question', 'title')),
      answer: stripHtml(ciGet(q, 'answerContext', 'answer', 'context')),
      attachments: helpAttachments(ciGet(q, 'attachments')),
    });
    i++;
  }
  return items;
}

export function normalizeHelpProblem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const resRaw = ciGet(raw, 'resolutionInfo');
  const res = resRaw && typeof resRaw === 'object' ? resRaw : {};
  const pid = ciGet(raw, 'queryProblemId', 'id');
  return {
    id: pid,
    title: text(ciGet(raw, 'title')),
    status: asInt(ciGet(raw, 'status'), 1) || 1,
    type: asInt(ciGet(raw, 'queryProblemType'), 1) || 1,
    level: asInt(ciGet(raw, 'queryProblemLevel')),
    dateReceived: isoClean(ciGet(raw, 'dateReceived', 'createdAt')),
    lastActivity: isoClean(ciGet(raw, 'lastActivity', 'modifiedAt')),
    messageNumber: asInt(ciGet(raw, 'messageNumber'), 0) || 0,
    unread: asInt(ciGet(raw, 'unreadMessageNumber', 'unreadMessages'), 0) || 0,
    hasUnread: Boolean(ciGet(raw, 'hasUnreadedMessages', 'hasUnreadMessages')),
    context: stripHtml(ciGet(raw, 'context', 'description', 'content')),
    schoolName: text(ciGet(raw, 'schoolName')),
    userFullName: text(ciGet(raw, 'userFullName', 'createdByFullName')),
    attachments: helpAttachments(ciGet(raw, 'attachments')),
    resolution: stripHtml(ciGet(res, 'resolution')) || stripHtml(ciGet(raw, 'resolution')),
  };
}

export function normalizeHelpProblems(raw) {
  let rows = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) rows = ciGet(raw, 'data', 'items');
  const items = [];
  for (const row of asList(rows)) {
    const p = normalizeHelpProblem(row);
    if (p && p.id !== null && p.id !== undefined) items.push(p);
  }
  return items;
}

const NOTIFICATION_KINDS = { 1: 'grade', 2: 'absence', 3: 'behaviour', 4: 'testAnnouncement' };

export function normalizeNotifications(raw) {
  const rows = Array.isArray(raw) ? raw : asList(raw);
  const items = [];
  let i = 0;
  for (const n of rows) {
    if (!n || typeof n !== 'object' || Array.isArray(n)) { i++; continue; }
    const kindId = asInt(ciGet(n, 'notificationKindId', 'kindId', 'kind'), 0);
    const messageRaw = ciGet(n, 'message', 'payload');
    let payload = messageRaw;
    if (typeof messageRaw === 'string') {
      try { payload = JSON.parse(messageRaw); } catch (e) { payload = { text: messageRaw }; }
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) payload = { text: text(payload) };
    let kind = NOTIFICATION_KINDS[kindId];
    if (!kind) {
      const action = text(ciGet(payload, 'action', 'Action')).toLowerCase();
      if (action.includes('announcement')) kind = 'announcement';
      else if (action.includes('grade')) kind = 'grade';
      else if (action.includes('absence')) kind = 'absence';
      else if (kindId === 11) kind = 'announcement';
      else kind = 'other';
    }
    items.push({
      id: ciGet(n, 'notificationId', 'id') || `notif-${i}`,
      date: isoClean(ciGet(n, 'date', 'createdAt')),
      isSeen: Boolean(ciGet(n, 'isSeen', 'seen')),
      kindId,
      kind,
      payload,
    });
    i++;
  }
  items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return { items, count: items.length };
}

export function normalizeCount(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.trunc(raw);
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) return parseInt(raw.trim(), 10);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const key of ['count', 'numberOfUnseenNotifications', 'value', 'data']) {
      if (key in raw) return normalizeCount(raw[key]);
    }
  }
  if (Array.isArray(raw)) return raw.length;
  return 0;
}

export function normalizeSystem(raw) {
  const d = asDict(raw);
  return {
    id: ciGet(d, 'id'),
    name: text(ciGet(d, 'name', 'version')),
    description: stripHtml(ciGet(d, 'description')),
  };
}

export function normalizeGrading(raw) {
  const d = asDict(raw);
  const out = {};
  for (const k of Object.keys(d)) out[k] = d[k];
  return out;
}

function stripProfessionYear(value) {
  return text(value).replace(/\s*\(\s*\d{4}\s*\/\s*\d{4}\s*\)\s*$/, '').trim();
}

export function normalizeStudentCard(raw) {
  const d = asDict(raw);
  const classes = asList(ciGet(d, 'classes'))
    .filter((c) => c && typeof c === 'object' && !Array.isArray(c))
    .map((c) => {
      const groupRaw = ciGet(c, 'group');
      const group = groupRaw && typeof groupRaw === 'object' && !Array.isArray(groupRaw) ? groupRaw : {};
      return {
        schoolYearId: asInt(ciGet(c, 'schoolYearId'), 0),
        classLevelId: asInt(ciGet(c, 'classLevelId'), 0),
        className: text(ciGet(c, 'className')),
        classValue: asInt(ciGet(c, 'classValue'), 0),
        schoolYear: text(ciGet(c, 'schoolYear')),
        isActive: Boolean(ciGet(c, 'isActive')),
        groupName: text(ciGet(group, 'name')),
        groupId: asInt(ciGet(group, 'groupId'), 0),
        startDate: text(ciGet(c, 'startDate')),
      };
    });
  const family = asList(ciGet(d, 'family'))
    .filter((p) => p && typeof p === 'object' && !Array.isArray(p))
    .map((p) => ({
      parentId: asInt(ciGet(p, 'parentId'), 0),
      fullName: text(ciGet(p, 'fullName')),
      relationType: text(ciGet(p, 'relationType')),
    }))
    .filter((p) => p.fullName);
  return {
    id: asInt(ciGet(d, 'id'), 0),
    fullName: text(ciGet(d, 'fullName')),
    fullNameWithParent: text(ciGet(d, 'fullNameWithParent')),
    email: text(ciGet(d, 'email')),
    picture: text(ciGet(d, 'picture')),
    dateOfBirth: text(ciGet(d, 'dateOfBirth')),
    gender: text(ciGet(d, 'gender')),
    municipalityOfBirth: text(ciGet(d, 'municipalityOfBirth')),
    placeOfBirth: text(ciGet(d, 'placeOfBirth')),
    address: text(ciGet(d, 'address')),
    profession: stripProfessionYear(ciGet(d, 'profession')),
    status: text(ciGet(d, 'status')),
    orderNumber: text(ciGet(d, 'orderNumber')),
    registerNumber: text(ciGet(d, 'registerNumber')),
    classes,
    family,
  };
}

export function decodeJwtClaims(token) {
  if (!token || typeof token !== 'string') return {};
  const parts = token.split('.');
  if (parts.length < 2) return {};
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder('utf-8').decode(bytes);
    const data = JSON.parse(json);
    return data && typeof data === 'object' ? data : {};
  } catch (e) {
    return {};
  }
}
