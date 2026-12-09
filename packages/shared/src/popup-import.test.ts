import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, parseDays, parseImport, parseTable, parseTime, type ImportLabels } from './popup-import.ts';

const WEEKDAYS = [
  ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'],
  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
];
const now = new Date('2026-12-09T10:00:00Z');

test('table: tab-separated paste and quoted CSV', () => {
  assert.deepEqual(parseTable('a\tb\n1\t2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseTable('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  assert.deepEqual(parseTable('a,b\n"line1\nline2",2'), [['a', 'b'], ['line1\nline2', '2']]);
});

test('dates: Israeli day-first formats', () => {
  assert.equal(parseDate('2026-12-20', now), '2026-12-20');
  assert.equal(parseDate('20/12/2026', now), '2026-12-20');
  assert.equal(parseDate('5.1.27', now), '2027-01-05');
  assert.equal(parseDate('20/12', now), '2026-12-20');
  assert.equal(parseDate('31/02/2026', now), null);
  assert.equal(parseDate('tomorrow', now), null);
});

test('times: 24-hour only', () => {
  assert.equal(parseTime('10'), '10:00');
  assert.equal(parseTime('9:30'), '09:30');
  assert.equal(parseTime('1930'), '19:30');
  assert.equal(parseTime('19.30'), '19:30');
  assert.equal(parseTime('25:00'), null);
});

test('days: letters, names, ranges, every day', () => {
  assert.deepEqual(parseDays('', WEEKDAYS), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseDays('כל יום', WEEKDAYS), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseDays('א-ה', WEEKDAYS), [0, 1, 2, 3, 4]);
  assert.deepEqual(parseDays('א׳–ה׳', WEEKDAYS), [0, 1, 2, 3, 4]);
  assert.deepEqual(parseDays('ראשון עד חמישי', WEEKDAYS), [0, 1, 2, 3, 4]);
  assert.deepEqual(parseDays('ימים ראשון-חמישי', WEEKDAYS), [0, 1, 2, 3, 4]);
  assert.deepEqual(parseDays('ו, ש', WEEKDAYS), [5, 6]);
  assert.deepEqual(parseDays('שני רביעי', WEEKDAYS), [1, 3]);
  assert.deepEqual(parseDays('Fri-Sun', WEEKDAYS), [0, 5, 6]);
  assert.equal(parseDays('מחר', WEEKDAYS), null);
});

const labels: ImportLabels = {
  columns: {
    title: ['שם'], short_description: ['תיאור קצר'], description: ['תיאור מלא'], category: ['קטגוריה'], city: ['עיר'],
    address: ['כתובת'], start_date: ['מתאריך'], end_date: ['עד תאריך'], days: ['ימים'], opens: ['נפתח ב'], closes: ['נסגר ב'],
    instagram: ['אינסטגרם'], website: ['אתר'], image: ['קישור לתמונה'],
  },
  categories: { food: ['אוכל', 'Food'], fashion: ['אופנה ועיצוב', 'Fashion & Design'], art: ['אמנות ותרבות', 'Art & Culture'] },
  cities: { 'תל אביב-יפו': 'tel-aviv', 'Tel Aviv-Yafo': 'tel-aviv', 'חיפה': 'haifa' },
  weekdays: WEEKDAYS,
};

test('import: maps headers in any order and reports problems per row', () => {
  const sheet = [
    'עיר\tשם\tקטגוריה\tכתובת\tמתאריך\tעד תאריך\tימים\tנפתח ב\tנסגר ב\tאינסטגרם\tקישור לתמונה',
    'תל אביב\tהמבורגר\tאוכל\tדיזנגוף 50\t20/12\t27/12\tא-ה\t12\t23\t@burger\thttps://x.test/a.jpg',
    'חיפה\tשוק\tאופנה\tהנמל 1\t27/12\t20/12\t\t\t\t\t',
    'נתניה\tx\tספורט\t\t\t\tמחר\t10\t\t\tnot-a-link',
  ].join('\n');
  const { drafts, missingColumns } = parseImport(sheet, labels, now);
  assert.deepEqual(missingColumns, []);
  assert.equal(drafts.length, 3);
  const [ok, order, bad] = drafts;
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.city, 'tel-aviv');
  assert.equal(ok.category, 'food');
  assert.deepEqual(ok.hours, { days: [0, 1, 2, 3, 4], opens: '12:00', closes: '23:00' });
  assert.equal(ok.image, 'https://x.test/a.jpg');
  assert.equal(ok.line, 2);
  assert.equal(order.category, 'fashion');
  assert.equal(order.hours, null);
  assert.deepEqual(order.problems, ['dates_order']);
  assert.deepEqual(bad.problems, ['title', 'category', 'city', 'address', 'start_date', 'end_date', 'days', 'hours']);
  assert.equal(bad.image, '');
});

test('import: partial category names', () => {
  const sheet = 'שם,קטגוריה,עיר,כתובת,מתאריך,עד תאריך\nא׳ב,תרבות,חיפה,x,1/1/27,2/1/27\nגד,Culture,חיפה,x,1/1/27,2/1/27';
  assert.deepEqual(parseImport(sheet, labels, now).drafts.map((d) => d.category), ['art', 'art']);
});

test('import: tells which required columns are missing', () => {
  assert.deepEqual(parseImport('שם,עיר\nא,חיפה', labels, now).missingColumns, ['category', 'address', 'start_date', 'end_date']);
});
