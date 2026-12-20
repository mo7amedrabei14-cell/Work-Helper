import { parseNumber, cellText } from '../../lib/normalize';
import { readSheets } from '../../lib/excel';
import { normalizeLocation, resolveLocation } from './country-map';

export interface EarthquakeMapping {
  headerRow: number;
  date: number;
  time: number;
  latitude: number;
  longitude: number;
  region: number;
  depth: number;
  magnitude: number;
}

export interface HeaderDetection {
  mapping: EarthquakeMapping | null;
  missing: string[];
}

export interface EarthquakeRow {
  date: string;
  month: string;
  country: string;
  magnitude: number | '';
  time: string;
  depth: string;
  region: string;
  status: string;
  lon: number;
  lat: number;
  extra: string;
}

export interface RowIssue {
  rowNumber: number;
  message: string;
}

export interface UnmappedRegion {
  region: string;
  count: number;
}

export interface EarthquakeResult {
  rows: EarthquakeRow[];
  sourceRows: number;
  issues: RowIssue[];
  unmappedRegions: UnmappedRegion[];
}

export interface EarthquakeSource {
  sheetName: string;
  rows: unknown[][];
}

export const OUTPUT_COLUMNS = [
  { header: 'التاريخ', key: 'date', width: 14 },
  { header: 'الشهر', key: 'month', width: 13 },
  { header: 'الدولة', key: 'country', width: 24 },
  { header: 'القوة بالريختر', key: 'magnitude', width: 15 },
  { header: 'التوقيت', key: 'time', width: 13 },
  { header: 'العمق', key: 'depth', width: 13 },
  { header: 'المنطقة', key: 'region', width: 38 },
  { header: 'الحالة', key: 'status', width: 18 },
  { header: 'lon', key: 'lon', width: 14 },
  { header: 'lat', key: 'lat', width: 14 },
  { header: '6', key: 'extra', width: 8 },
] as const;

const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

function headerKey(value: unknown): string {
  return normalizeLocation(value);
}

const HEADER_ALIASES = {
  date: ['DATE', 'EVENT DATE'],
  time: ['TIME UTC', 'UTC TIME', 'TIME'],
  latitude: ['LATITUDE', 'LAT'],
  longitude: ['LONGITUDE', 'LON', 'LONG'],
  region: ['REGION NAME', 'REGION', 'LOCATION'],
  depth: ['DEPTH', 'DEPTH KM'],
  magnitude: ['MAGNITUDE', 'MAGNITUDE MB', 'MAGNITUDE MW', 'MAGNITUDE ML', 'MAGNITUDE MS'],
} as const;

function findHeaderIndex(headers: unknown[], aliases: readonly string[]): number {
  return headers.findIndex((header) => aliases.includes(headerKey(header)));
}

/** Detect the source header row within the first 12 rows. */
export function detectEarthquakeHeaders(rows: unknown[][]): HeaderDetection {
  const required: (keyof typeof HEADER_ALIASES)[] = [
    'date', 'time', 'latitude', 'longitude', 'region', 'depth', 'magnitude',
  ];

  for (let headerRow = 0; headerRow < Math.min(rows.length, 12); headerRow++) {
    const headers = rows[headerRow] ?? [];
    const found = Object.fromEntries(
      required.map((field) => [field, findHeaderIndex(headers, HEADER_ALIASES[field])])
    ) as Record<(typeof required)[number], number>;

    if (required.every((field) => found[field] >= 0)) {
      return { mapping: { headerRow, ...found }, missing: [] };
    }
  }

  const firstHeaders = rows.slice(0, 12).flat().map(headerKey);
  const missing = required
    .filter((field) => !firstHeaders.some((header) => HEADER_ALIASES[field].includes(header)))
    .map((field) => ({
      date: 'Date',
      time: 'Time (UTC)',
      latitude: 'Latitude',
      longitude: 'Longitude',
      region: 'Region name',
      depth: 'Depth',
      magnitude: 'Magnitude',
    })[field]);
  return {
    mapping: null,
    missing: missing.length ? missing : ['صف العناوين غير مكتمل أو موزع على أكثر من صف'],
  };
}

function countSeparators(line: string, separator: string): number {
  let count = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (char === separator && !quoted) {
      count++;
    }
  }
  return count;
}

function chooseDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim()).slice(0, 12);
  const candidates = [';', '\t', ','];
  return candidates
    .map((separator) => ({
      separator,
      score: lines.reduce((sum, line) => sum + countSeparators(line, separator), 0),
    }))
    .sort((a, b) => b.score - a.score)[0]?.separator ?? ';';
}

/** CSV/TSV parser that respects quoted fields and tabs/commas inside region names. */
export function parseDelimitedText(input: string, delimiterOverride?: string): unknown[][] {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) return [];
  const delimiter = delimiterOverride || chooseDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

export async function readEarthquakeSource(file: File): Promise<EarthquakeSource> {
  if (/\.(csv|txt)$/i.test(file.name)) {
    return { sheetName: file.name, rows: parseDelimitedText(await file.text()) };
  }

  const sheets = await readSheets(file);
  const matching = sheets.find((sheet) => detectEarthquakeHeaders(sheet.rows).mapping);
  if (matching) return { sheetName: matching.name, rows: matching.rows };
  if (sheets[0]) return { sheetName: sheets[0].name, rows: sheets[0].rows };
  return { sheetName: file.name, rows: [] };
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  return Number.isNaN(date.getTime()) ? null : date;
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
}

function dateOutput(value: unknown): { date: string; month: string } | null {
  let year = 0;
  let month = 0;
  let day = 0;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    year = value.getUTCFullYear();
    month = value.getUTCMonth() + 1;
    day = value.getUTCDate();
  } else if (typeof value === 'number') {
    const parsed = excelSerialToDate(value);
    if (!parsed) return null;
    year = parsed.getUTCFullYear();
    month = parsed.getUTCMonth() + 1;
    day = parsed.getUTCDate();
  } else {
    const text = cellText(value);
    const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    const dmy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (iso) {
      year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
    } else if (dmy) {
      day = Number(dmy[1]); month = Number(dmy[2]); year = Number(dmy[3]);
      if (year < 100) year += 2000;
    } else {
      return null;
    }
  }

  if (!validDateParts(year, month, day)) return null;
  return {
    date: `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`,
    month: MONTHS[month - 1],
  };
}

function timeOutput(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds()]
      .map((part) => String(part).padStart(2, '0')).join(':');
  }
  if (typeof value === 'number' && value >= 0 && value < 1) {
    const seconds = Math.round(value * 86400) % 86400;
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return [h, m, s].map((part) => String(part).padStart(2, '0')).join(':');
  }
  const text = cellText(value);
  const match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return [hour, minute, second].map((part) => String(part).padStart(2, '0')).join(':');
}

function plainNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

function depthOutput(value: unknown): string {
  const raw = cellText(value);
  if (!raw) return '';
  if (/\bkm\b/i.test(raw)) return raw.replace(/\bkm\b/gi, 'KM');
  const number = parseNumber(value);
  return number == null ? raw : `${plainNumber(number)} KM`;
}

/**
 * These are direct equivalents of the workbook formulas:
 * =IF(D3="", "", IF(D3<5, "4 ≥ 5","Up To 5 Mg"))
 * =IF(D3>5.9,"Up To 6 Mg","")
 */
export function classifyMagnitude(magnitude: number | null): string {
  if (magnitude == null) return '';
  return magnitude < 5 ? '4 ≥ 5' : 'Up To 5 Mg';
}

export function classifySixColumn(magnitude: number | null): string {
  if (magnitude == null) return '';
  return magnitude > 5.9 ? 'Up To 6 Mg' : '';
}

export function transformEarthquakes(rows: unknown[][], mapping: EarthquakeMapping): EarthquakeResult {
  const output: EarthquakeRow[] = [];
  const issues: RowIssue[] = [];
  const unmapped = new Map<string, number>();
  let sourceRows = 0;

  for (let index = mapping.headerRow + 1; index < rows.length; index++) {
    const row = rows[index] ?? [];
    if (!row.some((value) => cellText(value) !== '')) continue;
    sourceRows++;

    const rowNumber = index + 1;
    const date = dateOutput(row[mapping.date]);
    const time = timeOutput(row[mapping.time]);
    const latitude = parseNumber(row[mapping.latitude]);
    const longitude = parseNumber(row[mapping.longitude]);
    const magnitudeRaw = cellText(row[mapping.magnitude]);
    const magnitude = magnitudeRaw === '' ? null : parseNumber(row[mapping.magnitude]);
    const problems: string[] = [];

    if (!date) problems.push('التاريخ غير صالح');
    if (!time) problems.push('التوقيت غير صالح');
    if (latitude == null || latitude < -90 || latitude > 90) problems.push('خط العرض غير صالح');
    if (longitude == null || longitude < -180 || longitude > 180) problems.push('خط الطول غير صالح');
    if (magnitudeRaw !== '' && (magnitude == null || magnitude < 0 || magnitude > 10)) {
      problems.push('قوة الزلزال غير صالحة');
    }

    if (problems.length) {
      issues.push({ rowNumber, message: problems.join('، ') });
      continue;
    }

    const region = cellText(row[mapping.region]);
    const country = resolveLocation(region) ?? 'غير محدد';
    if (country === 'غير محدد') {
      const key = region || '(منطقة فارغة)';
      unmapped.set(key, (unmapped.get(key) ?? 0) + 1);
    }

    output.push({
      date: date!.date,
      month: date!.month,
      country,
      magnitude: magnitude ?? '',
      time: time!,
      depth: depthOutput(row[mapping.depth]),
      region,
      status: classifyMagnitude(magnitude),
      lon: longitude!,
      lat: latitude!,
      extra: classifySixColumn(magnitude),
    });
  }

  const unmappedRegions = [...unmapped.entries()]
    .map(([region, count]) => ({ region, count }))
    .sort((a, b) => b.count - a.count || a.region.localeCompare(b.region));

  // Stable chronological order: earlier dates first; preserve source order within each day.
  output.sort((a, b) => a.date.localeCompare(b.date));

  return { rows: output, sourceRows, issues, unmappedRegions };
}

export function toMatrix(result: EarthquakeResult): (string | number)[][] {
  return [
    OUTPUT_COLUMNS.map((column) => column.header),
    ...result.rows.map((row) => [
      row.date, row.month, row.country, row.magnitude, row.time,
      row.depth, row.region, row.status, row.lon, row.lat, row.extra,
    ]),
  ];
}

export const EARTHQUAKE_NUMBER_FORMATS: Record<number, string> = {
  4: '0.##',
  9: '0.000',
  10: '0.000',
};
