// Arabic-tolerant text normalisation, digit parsing and date formatting.
// Used by the header matcher, so it must be stable across dialects of the same
// header string (ة/ه, أ/ا, tatweel, tashkeel, extra spaces, punctuation).

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const AR_INDIC = /[\u0660-\u0669]/g;
const FA_DIGITS = /[\u06F0-\u06F9]/g;

export function toLatinDigits(input: string): string {
  return input
    .replace(AR_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(FA_DIGITS, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeAr(input: unknown): string {
  if (input == null) return '';
  let s = toLatinDigits(String(input));
  s = s.replace(TASHKEEL, '').replace(/\u0640/g, '');
  s = s
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // أ إ آ ٱ -> ا
    .replace(/\u0649/g, '\u064A') // ى -> ي
    .replace(/\u0629/g, '\u0647') // ة -> ه
    .replace(/\u0624/g, '\u0648') // ؤ -> و
    .replace(/\u0626/g, '\u064A'); // ئ -> ي
  s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function cellText(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).replace(/\s+/g, ' ').trim();
}

export function parseNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return null;
  const s = toLatinDigits(String(value))
    .replace(/[,\u066C\u060C\u00A0\s]/g, '')
    .replace(/[^\d.\-]/g, '');
  if (!s || s === '-' || s === '.') return null;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

/**
 * Always returns dd/mm/yyyy text.
 * Handles Excel serial numbers (read raw, never through a Date object, so the
 * browser timezone can never shift the day), Date objects, and text in
 * d/m/y, y-m-d or d.m.y form. Anything unrecognised is returned trimmed as-is.
 */
export function formatDate(value: unknown): string {
  if (value == null || value === '') return '';

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return `${pad2(value.getUTCDate())}/${pad2(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value < 1 || value > 2958465) return String(value);
    const d = new Date(EXCEL_EPOCH_UTC + Math.round(value) * 86400000);
    return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  }

  const s = toLatinDigits(String(value)).trim();
  if (!s) return '';

  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${pad2(+iso[3])}/${pad2(+iso[2])}/${iso[1]}`;

  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmy) {
    let year = dmy[3];
    if (year.length === 2) year = '20' + year;
    const day = +dmy[1];
    const month = +dmy[2];
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${pad2(day)}/${pad2(month)}/${year}`;
    }
  }

  return s;
}
