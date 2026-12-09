// Bulk import of pop-ups from a spreadsheet (pasted from Google Sheets / Excel, or a CSV file).
// Pure functions only: the admin screen does the geocoding, the preview and the saving.

/** Columns of the import template, in order. Header names come from i18n ("import.columns.<key>"). */
export const IMPORT_COLUMNS = [
  'title',
  'short_description',
  'description',
  'category',
  'city',
  'address',
  'start_date',
  'end_date',
  'days',
  'opens',
  'closes',
  'instagram',
  'website',
  'image',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export type ImportProblem =
  | 'title'
  | 'category'
  | 'city'
  | 'address'
  | 'start_date'
  | 'end_date'
  | 'dates_order'
  | 'days'
  | 'hours';

export interface ImportDraft {
  /** 1-based line in the sheet (header = line 1), so the admin can find it. */
  line: number;
  title: string;
  short_description: string;
  description: string;
  category: string | null;
  city: string | null;
  address: string;
  start_date: string | null;
  end_date: string | null;
  /** null = open all day (no hours given) */
  hours: { days: number[]; opens: string; closes: string } | null;
  instagram: string;
  website: string;
  image: string;
  problems: ImportProblem[];
}

export interface ImportLabels {
  /** Column header names in every language, e.g. { title: ['שם', 'اسم', 'Name'] }. */
  columns: Record<ImportColumn, string[]>;
  /** Category names in every language, e.g. { food: ['אוכל', 'طعام', 'Food'] }. */
  categories: Record<string, string[]>;
  /** City names (any language) → city slug. */
  cities: Record<string, string>;
  /** Weekday names Sunday..Saturday, one list per language. */
  weekdays: string[][];
}

// ---------- table ----------

/** Splits pasted text or a CSV file into rows. Tab-separated (copied from a sheet) or comma-separated, with "quotes". */
export function parseTable(text: string): string[][] {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const firstLine = clean.split('\n', 1)[0] ?? '';
  const sep = firstLine.includes('\t') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some((v) => v !== ''));
}

/** A CSV line for the downloadable template (Excel-safe quoting). */
export function toCsvLine(values: string[]): string {
  return values.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',');
}

// ---------- values ----------

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[֑-ׇ]/g, '') // Hebrew niqqud
    .replace(/[״"׳'`]/g, '')
    .replace(/[\s\-–_.,:]+/g, ' ')
    .trim();

/** "2026-12-20", "20/12/2026", "20.12.26", "20/12" → "2026-12-20". Day first, as in Israel. */
export function parseDate(input: string, now: Date = new Date()): string | null {
  const s = input.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?$/.exec(s);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = dmy[3] ? Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]) : now.getFullYear();
  } else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "10", "9:30", "1930", "19.30" → "10:00", "09:30", "19:30". */
export function parseTime(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return `${String(h === 24 ? 0 : h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const HEBREW_DAY_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
const EVERY_DAY = ['כל יום', 'כל הימים', 'כל השבוע', 'كل يوم', 'كل الأيام', 'every day', 'daily', 'all week', 'all'];

/**
 * Days of the week (0 = Sunday). Empty or "כל יום" → every day.
 * "א-ה", "א׳–ה׳", "ראשון-חמישי", "ו,ש", "Sun-Thu", "שני רביעי" all work.
 */
export function parseDays(input: string, weekdays: string[][]): number[] | null {
  const s = norm(input);
  if (!s || EVERY_DAY.includes(s)) return [0, 1, 2, 3, 4, 5, 6];
  const one = (token: string): number | null => {
    const t = norm(token);
    if (!t) return null;
    const letter = HEBREW_DAY_LETTERS.indexOf(t);
    if (letter >= 0) return letter;
    for (const names of weekdays) {
      const i = names.findIndex((n) => {
        const name = norm(n);
        return name === t || (t.length >= 3 && name.startsWith(t)) || name.replace(/^יום /, '') === t;
      });
      if (i >= 0) return i;
    }
    return null;
  };
  // "יום ראשון עד חמישי" → "ראשון-חמישי"; then each token is one day or a range.
  const tokens = input
    .replace(/(^|\s)(?:ימים|ימי|יום|ב?ימי)(?=\s)/g, ' ')
    .replace(/\s+(?:עד|إلى|to)\s+/gi, '-')
    .replace(/\s*[-–]\s*/g, '-')
    .split(/[\s,،;/]+/)
    .filter(Boolean);
  const days = new Set<number>();
  for (const token of tokens) {
    const range = token.split('-');
    if (range.length === 2 && range[0] && range[1]) {
      const a = one(range[0]);
      const b = one(range[1]);
      if (a === null || b === null) return null;
      for (let i = a; ; i = (i + 1) % 7) {
        days.add(i);
        if (i === b) break;
      }
    } else {
      const d = one(token);
      if (d === null) return null;
      days.add(d);
    }
  }
  return days.size ? [...days].sort((x, y) => x - y) : null;
}

function matchName(input: string, table: Record<string, string[]>): string | null {
  const s = norm(input);
  if (!s) return null;
  for (const [slug, names] of Object.entries(table)) {
    if (norm(slug) === s || names.some((n) => norm(n) === s)) return slug;
  }
  // "אופנה" matches "אופנה ועיצוב", "תרבות" matches "אמנות ותרבות" (only when exactly one name fits).
  const words = (n: string) => norm(n).split(' ').map((w) => w.replace(/^ו(?=.{2})/, ''));
  const hits = Object.entries(table).filter(([, names]) =>
    names.some((n) => norm(n).startsWith(s) || s.startsWith(norm(n)) || words(n).includes(s.replace(/^ו(?=.{2})/, ''))),
  );
  return hits.length === 1 ? hits[0][0] : null;
}

// ---------- rows ----------

/** Turns the pasted table into drafts. The first row must be the header row (any language, any column order). */
export function parseImport(text: string, labels: ImportLabels, now: Date = new Date()): { drafts: ImportDraft[]; missingColumns: ImportColumn[] } {
  const rows = parseTable(text);
  if (rows.length === 0) return { drafts: [], missingColumns: ['title'] };
  const header = rows[0].map(norm);
  const index = {} as Record<ImportColumn, number>;
  for (const col of IMPORT_COLUMNS) {
    const names = [col, ...labels.columns[col]].map(norm);
    index[col] = header.findIndex((h) => names.includes(h));
  }
  // No address = shown at the town's center (kibbutzim, moshavim), so it isn't required.
  const required: ImportColumn[] = ['title', 'category', 'city', 'start_date', 'end_date'];
  const missingColumns = required.filter((c) => index[c] < 0);
  const cityTable: Record<string, string[]> = {};
  for (const [name, slug] of Object.entries(labels.cities)) (cityTable[slug] ??= []).push(name);

  const drafts = rows.slice(1).map((row, i): ImportDraft => {
    const get = (c: ImportColumn) => (index[c] >= 0 ? (row[index[c]] ?? '').trim() : '');
    const problems: ImportProblem[] = [];
    const title = get('title');
    if (title.length < 2) problems.push('title');
    const category = matchName(get('category'), labels.categories);
    if (!category) problems.push('category');
    const city = matchName(get('city'), cityTable);
    if (!city) problems.push('city');
    const address = get('address');
    const start = parseDate(get('start_date'), now);
    if (!start) problems.push('start_date');
    const end = parseDate(get('end_date'), now);
    if (!end) problems.push('end_date');
    if (start && end && end < start) problems.push('dates_order');

    let hours: ImportDraft['hours'] = null;
    const opensRaw = get('opens');
    const closesRaw = get('closes');
    if (opensRaw || closesRaw) {
      const opens = parseTime(opensRaw);
      const closes = parseTime(closesRaw);
      const days = parseDays(get('days'), labels.weekdays);
      if (!days) problems.push('days');
      if (!opens || !closes) problems.push('hours');
      hours = { days: days ?? [], opens: opens ?? '', closes: closes ?? '' };
    }
    return {
      line: i + 2,
      title,
      short_description: get('short_description'),
      description: get('description'),
      category,
      city,
      address,
      start_date: start,
      end_date: end,
      hours,
      instagram: get('instagram'),
      website: get('website'),
      image: /^https?:\/\//i.test(get('image')) ? get('image') : '',
      problems,
    };
  });
  return { drafts, missingColumns };
}
