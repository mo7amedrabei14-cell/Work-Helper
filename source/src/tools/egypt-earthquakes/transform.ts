import { cellText, parseNumber, toLatinDigits } from '../../lib/normalize';
import { readSheets } from '../../lib/excel';
import { normalizeLocation } from '../global-earthquakes/country-map';
import { parseDelimitedText } from '../global-earthquakes/transform';

export interface EgyptEarthquakeMapping {
  headerRow: number;
  datetime: number;
  latitude: number;
  longitude: number;
  depth: number;
  magnitude: number;
  place: number;
  majorPlace: number;
  /** Detected automatically when the input is a Web Scraper export. */
  sourceType?: 'athena' | 'web-scraper';
  rawData?: number;
  scraperDateTime?: number;
  scraperLocation?: number;
}

export interface EgyptEarthquakeDetection {
  mapping: EgyptEarthquakeMapping | null;
  missing: string[];
}

export interface EgyptEarthquakeRow {
  date: string;
  time: string;
  dis: string;
  mag: number | '';
  location: string;
  typeOfMag: string;
  lon: number;
  lat: number;
}

export interface EgyptEarthquakeIssue {
  rowNumber: number;
  message: string;
}

export interface EgyptEarthquakeResult {
  rows: EgyptEarthquakeRow[];
  sourceRows: number;
  issues: EgyptEarthquakeIssue[];
  missingLocations: number;
}

export interface EgyptEarthquakeSource {
  sheetName: string;
  rows: unknown[][];
}

export const OUTPUT_COLUMNS = [
  { header: 'date', key: 'date', width: 14 },
  { header: 'time', key: 'time', width: 13 },
  { header: 'dis', key: 'dis', width: 13 },
  { header: 'mag', key: 'mag', width: 11 },
  { header: 'location', key: 'location', width: 36 },
  { header: 'Type of Mag', key: 'typeOfMag', width: 15 },
  { header: 'lon', key: 'lon', width: 14 },
  { header: 'lat', key: 'lat', width: 14 },
] as const;

export const EGYPT_EARTHQUAKE_NUMBER_FORMATS: Record<number, string> = {
  4: '0.##',
  7: '0.####',
  8: '0.####',
};

const HEADER_ALIASES = {
  datetime: ['DATETIME', 'DATE TIME', 'UTC DATETIME'],
  latitude: ['LATITUDE', 'LAT'],
  longitude: ['LONGITUDE', 'LON', 'LONG'],
  depth: ['DEPTH KM', 'DEPTH'],
  magnitude: ['MAGNITUDE', 'MAG'],
  place: ['PLACE', 'LOCATION'],
  majorPlace: ['MAJOR PLACE', 'MAJOR PLACE NAME', 'MAJOR LOCATION'],
} as const;

function headerKey(value: unknown): string {
  return normalizeLocation(value);
}

function findHeaderIndex(headers: unknown[], aliases: readonly string[]): number {
  return headers.findIndex((header) => aliases.includes(headerKey(header)));
}

/** Locate the Athena header row, even when a title row appears above it. */
export function detectEgyptEarthquakeHeaders(rows: unknown[][]): EgyptEarthquakeDetection {
  const required: (keyof typeof HEADER_ALIASES)[] = [
    'datetime', 'latitude', 'longitude', 'depth', 'magnitude',
  ];

  for (let headerRow = 0; headerRow < Math.min(rows.length, 12); headerRow++) {
    const headers = rows[headerRow] ?? [];
    const found = Object.fromEntries(
      (Object.keys(HEADER_ALIASES) as (keyof typeof HEADER_ALIASES)[])
        .map((field) => [field, findHeaderIndex(headers, HEADER_ALIASES[field])])
    ) as Record<keyof typeof HEADER_ALIASES, number>;

    if (
      required.every((field) => found[field] >= 0) &&
      (found.majorPlace >= 0 || found.place >= 0)
    ) {
      return {
        mapping: {
          headerRow,
          datetime: found.datetime,
          latitude: found.latitude,
          longitude: found.longitude,
          depth: found.depth,
          magnitude: found.magnitude,
          place: found.place,
          majorPlace: found.majorPlace,
          sourceType: 'athena',
        },
        missing: [],
      };
    }
  }

  // Web Scraper exports have one RawData cell containing the whole Athena
  // event summary instead of separate datetime/coordinate/location columns.
  for (let headerRow = 0; headerRow < Math.min(rows.length, 12); headerRow++) {
    const headers = (rows[headerRow] ?? []).map((value) =>
      cellText(value).toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    );
    const rawData = headers.findIndex((value) =>
      ['RAWDATA', 'RAW DATA', 'RAW DATA TEXT'].includes(value.replace(/\s/g, ''))
    );
    if (rawData >= 0) {
      const dateTime = headers.findIndex((value) => ['DATE TIME', 'DATETIME'].includes(value));
      const location = headers.findIndex((value) => value === 'LOCATION');
      return {
        mapping: {
          headerRow,
          datetime: -1,
          latitude: -1,
          longitude: -1,
          depth: -1,
          magnitude: -1,
          place: -1,
          majorPlace: -1,
          sourceType: 'web-scraper',
          rawData,
          scraperDateTime: dateTime,
          scraperLocation: location,
        },
        missing: [],
      };
    }
  }

  const firstHeaders = rows.slice(0, 12).flat().map(headerKey);
  const missing = required
    .filter((field) => !firstHeaders.some((header) => HEADER_ALIASES[field].includes(header)))
    .map((field) => ({
      datetime: 'datetime',
      latitude: 'latitude',
      longitude: 'longitude',
      depth: 'depth (km)',
      magnitude: 'magnitude',
    })[field]);

  if (
    !firstHeaders.some((header) => HEADER_ALIASES.place.includes(header)) &&
    !firstHeaders.some((header) => HEADER_ALIASES.majorPlace.includes(header))
  ) {
    missing.push('major place أو place');
  }

  return {
    mapping: null,
    missing: missing.length ? missing : ['صف العناوين غير مكتمل أو موزع على أكثر من صف'],
  };
}

const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

function validDateParts(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day;
}

function dateTimeParts(value: unknown): { date: string; time: string } | null {
  let dateValue: Date | null = null;

  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) dateValue = value;
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 1 && value <= 2958465) {
      dateValue = new Date(EXCEL_EPOCH_UTC + Math.round(value * 86400000));
    }
  } else {
    const text = toLatinDigits(cellText(value)).replace(/\u00a0/g, ' ').trim();
    if (!text) return null;

    // Athena's Web Scraper writes "YYYY-MM-DD HH:mm:ss.sss UTC".
    const normalizedText = text.replace(
      /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s+(?:UTC|GMT)$/i,
      '$1T$2Z'
    );

    // Explicit offsets (including Athena's trailing Z and scraper UTC) are converted to UTC.
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalizedText)) {
      const parsed = new Date(normalizedText);
      if (!Number.isNaN(parsed.getTime())) dateValue = parsed;
    } else {
      // Timezone-less timestamps are read literally, without using the local timezone.
      const match = normalizedText.match(
        /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/
      );
      if (match) {
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const hour = Number(match[4]);
        const minute = Number(match[5]);
        const second = Number(match[6] ?? 0);
        if (
          validDateParts(year, month, day) &&
          hour >= 0 && hour <= 23 &&
          minute >= 0 && minute <= 59 &&
          second >= 0 && second <= 59
        ) {
          dateValue = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
        }
      }
    }
  }

  if (!dateValue || Number.isNaN(dateValue.getTime())) return null;

  const year = dateValue.getUTCFullYear();
  const month = dateValue.getUTCMonth() + 1;
  const day = dateValue.getUTCDate();
  if (!validDateParts(year, month, day)) return null;

  const pad = (part: number) => String(part).padStart(2, '0');
  return {
    date: year + '/' + pad(month) + '/' + pad(day),
    time: pad(dateValue.getUTCHours()) + ':' + pad(dateValue.getUTCMinutes()) + ':' + pad(dateValue.getUTCSeconds()),
  };
}

function plainNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

function depthOutput(value: unknown): string {
  const raw = cellText(value);
  if (!raw) return '';
  const number = parseNumber(value);
  if (number != null) return plainNumber(number) + ' KM';
  return /\bkm\b/i.test(raw) ? raw.replace(/\bkm\b/gi, 'KM') : raw + ' KM';
}

/** Matches the user's Excel nested-IF formula exactly. */
export function classifyEgyptMagnitude(magnitude: number | null): string {
  if (magnitude == null) return '';
  if (magnitude < 1) return '<1';
  if (magnitude < 2) return '1:2';
  if (magnitude < 3) return '2:3';
  if (magnitude < 4) return '3:4';
  if (magnitude < 5) return '4:5';
  if (magnitude < 6) return '5:6';
  if (magnitude < 7) return '6:7';
  return '≥7';
}


interface ParsedWebScraperEvent {
  datetime: string;
  depth: string;
  magnitude: string;
  latitude: number | null;
  longitude: number | null;
  place: string;
  majorPlace: string;
}

/** Parse the text-only Athena page summary captured in a Web Scraper RawData cell. */
export function parseEgyptWebScraperRawData(value: unknown): ParsedWebScraperEvent {
  const raw = cellText(value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const datetimeMatch = raw.match(
    /\b(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:\s+(?:UTC|GMT))?)\b/i
  );
  const datetime = datetimeMatch
    ? datetimeMatch[1].replace(
        /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:\s+(?:UTC|GMT))?$/i,
        '$1T$2Z'
      )
    : '';

  const afterDate = datetimeMatch
    ? raw.slice(datetimeMatch.index! + datetimeMatch[0].length)
    : raw;
  const measurements = afterDate.match(
    /^\s*(\d+(?:\.\d+)?)\s*km\s*(\d+(?:\.\d+)?)\s*([A-Za-z]{1,4})\b/i
  );

  const coordinateMatch = raw.match(
    /(-?\d+(?:\.\d+)?)\s*°?\s*([NS])\s*,\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])/i
  );

  let latitude: number | null = null;
  let longitude: number | null = null;
  let place = '';
  let majorPlace = '';

  if (coordinateMatch) {
    const latitudeValue = Math.abs(Number(coordinateMatch[1]));
    const longitudeValue = Math.abs(Number(coordinateMatch[3]));
    latitude = coordinateMatch[2].toUpperCase() === 'S' ? -latitudeValue : latitudeValue;
    longitude = coordinateMatch[4].toUpperCase() === 'W' ? -longitudeValue : longitudeValue;

    const afterCoordinates = raw.slice(
      coordinateMatch.index! + coordinateMatch[0].length
    );
    const metadata = /\b(?:Time Error|Analysis Type|Time RMS|Num\.?\s*Stations|Depth Error|Reference Elevation|Max\.?\s*Intensity|Azimuth|Effects Type|Magnitudes|Origin Details)\s*:/i.exec(afterCoordinates);
    const locationText = (metadata
      ? afterCoordinates.slice(0, metadata.index)
      : afterCoordinates).trim();

    const majorMatch = /\d+(?:\.\d+)?\s*km\s+[NSEW]{1,2}\s+of\s+/i.exec(locationText);
    if (majorMatch) {
      place = locationText.slice(0, majorMatch.index).trim();
      majorPlace = locationText.slice(majorMatch.index).trim();
    } else {
      const placeMatch = /\d+(?:\.\d+)?\s*km\s+from\s+.+/i.exec(locationText);
      place = placeMatch ? placeMatch[0].trim() : locationText;
    }
  }

  return {
    datetime,
    depth: measurements ? measurements[1] + ' km' : '',
    magnitude: measurements ? measurements[2] : '',
    latitude,
    longitude,
    place,
    majorPlace,
  };
}

function detectEgyptDelimitedDelimiter(input: string): string {
  const firstLine = input.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const candidates = ['\t', ',', ';'];
  const counts = candidates.map((delimiter) => {
    let count = 0;
    let quoted = false;
    for (let index = 0; index < firstLine.length; index++) {
      const character = firstLine[index];
      if (character === '"') {
        if (quoted && firstLine[index + 1] === '"') index++;
        else quoted = !quoted;
      } else if (character === delimiter && !quoted) {
        count++;
      }
    }
    return { delimiter, count };
  });
  return counts.sort((left, right) => right.count - left.count)[0]?.delimiter ?? '\t';
}

export async function readEgyptEarthquakeSource(file: File): Promise<EgyptEarthquakeSource> {
  if (/\.(csv|txt|tsv)$/i.test(file.name)) {
    const text = await file.text();
    const delimiter = detectEgyptDelimitedDelimiter(text);
    return { sheetName: file.name, rows: parseDelimitedText(text, delimiter) };
  }

  const sheets = await readSheets(file);
  const matching = sheets.find((sheet) => detectEgyptEarthquakeHeaders(sheet.rows).mapping);
  if (matching) return { sheetName: matching.name, rows: matching.rows };
  if (sheets[0]) return { sheetName: sheets[0].name, rows: sheets[0].rows };
  return { sheetName: file.name, rows: [] };
}

export function transformEgyptEarthquakes(
  rows: unknown[][],
  mapping: EgyptEarthquakeMapping
): EgyptEarthquakeResult {
  const output: EgyptEarthquakeRow[] = [];
  const issues: EgyptEarthquakeIssue[] = [];
  let sourceRows = 0;
  let missingLocations = 0;

  for (let index = mapping.headerRow + 1; index < rows.length; index++) {
    const row = rows[index] ?? [];
    if (!row.some((value) => cellText(value) !== '')) continue;
    sourceRows++;

    const rowNumber = index + 1;
    const isWebScraper = mapping.sourceType === 'web-scraper';
    const scraped = isWebScraper
      ? parseEgyptWebScraperRawData(row[mapping.rawData ?? -1])
      : null;

    const timestampValue = isWebScraper
      ? (row[mapping.scraperDateTime ?? -1] || scraped?.datetime)
      : row[mapping.datetime];
    const timestamp = dateTimeParts(timestampValue);
    const latitude = isWebScraper ? (scraped?.latitude ?? null) : parseNumber(row[mapping.latitude]);
    const longitude = isWebScraper ? (scraped?.longitude ?? null) : parseNumber(row[mapping.longitude]);
    const magnitudeRaw = isWebScraper ? (scraped?.magnitude ?? '') : cellText(row[mapping.magnitude]);
    const magnitude = magnitudeRaw === '' ? null : parseNumber(magnitudeRaw);
    const depthValue = isWebScraper ? (scraped?.depth ?? '') : row[mapping.depth];
    const problems: string[] = [];

    if (!timestamp) problems.push('datetime غير صالح');
    if (latitude == null || latitude < -90 || latitude > 90) problems.push('latitude غير صالح');
    if (longitude == null || longitude < -180 || longitude > 180) problems.push('longitude غير صالح');
    if (magnitudeRaw !== '' && magnitude == null) problems.push('magnitude غير صالح');

    if (problems.length) {
      issues.push({ rowNumber, message: problems.join('، ') });
      continue;
    }

    const majorPlace = isWebScraper
      ? (scraped?.majorPlace ?? '')
      : mapping.majorPlace >= 0 ? cellText(row[mapping.majorPlace]) : '';
    const place = isWebScraper
      ? (scraped?.place || cellText(row[mapping.scraperLocation ?? -1]))
      : mapping.place >= 0 ? cellText(row[mapping.place]) : '';
    const location = majorPlace || place;
    if (!location) missingLocations++;

    output.push({
      date: timestamp!.date,
      time: timestamp!.time,
      dis: depthOutput(depthValue),
      mag: magnitude ?? '',
      location,
      typeOfMag: classifyEgyptMagnitude(magnitude),
      lon: longitude!,
      lat: latitude!,
    });
  }

  // Stable chronological order: earlier dates first; preserve source order within each day.
  output.sort((a, b) => a.date.localeCompare(b.date));

  return { rows: output, sourceRows, issues, missingLocations };
}

export function toMatrix(result: EgyptEarthquakeResult): (string | number)[][] {
  return [
    OUTPUT_COLUMNS.map((column) => column.header),
    ...result.rows.map((row) => [
      row.date,
      row.time,
      row.dis,
      row.mag,
      row.location,
      row.typeOfMag,
      row.lon,
      row.lat,
    ]),
  ];
}
