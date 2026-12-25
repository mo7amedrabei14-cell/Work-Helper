import { cellText, normalizeAr } from '../../lib/normalize';
import type { SheetTable } from '../../lib/excel';

export const CLASSIFICATION_COLUMNS = [
  { header: 'تصنيف النشاط', key: 'activityClassification', width: 22 },
  { header: 'نوع النشاط', key: 'activityType', width: 22 },
  { header: 'تفاصيل النشاط', key: 'activityDetails', width: 42 },
  { header: 'النوع', key: 'type', width: 20 },
  { header: 'اسم النوع', key: 'typeName', width: 28 },
  { header: 'نوع الحدث', key: 'eventType', width: 18 },
  { header: 'اسم المهمة', key: 'taskName', width: 48 },
] as const;

export interface TaxonomyRecord {
  /** Search phrase copied from the reference task-name / keyword column (V). */
  matchPhrase: string;
  activityClassification: string;
  activityType: string;
  activityDetails: string;
  type: string;
  typeName: string;
}

export interface ClassifiedTaskRow extends TaxonomyRecord {
  eventType: '';
  taskName: string;
  score: number;
  status: 'matched' | 'review' | 'unmatched';
  matchedType: string;
}

export interface ClassificationResult {
  rows: ClassifiedTaskRow[];
  matched: number;
  needsReview: number;
  unmatched: number;
}

export type TaxonomyParseResult =
  | { ok: true; sheetName: string; records: TaxonomyRecord[] }
  | { ok: false; error: string };

type TaxonomyField = Exclude<keyof TaxonomyRecord, 'matchPhrase'>;

const FIELD_ALIASES: Record<TaxonomyField, string[]> = {
  activityClassification: ['تصنيف النشاط', 'activity classification', 'activity category'],
  activityType: ['نوع النشاط', 'activity type'],
  activityDetails: ['تفاصيل النشاط', 'وصف النشاط', 'activity details', 'activity description'],
  type: ['النوع', 'classification type'],
  typeName: ['اسم النوع', 'اسم نوع النشاط', 'اسم التصنيف', 'type name', 'classification name'],
};

const MATCH_PHRASE_ALIASES = [
  'اسم المهمة', 'اسم الاستمارة', 'اسم النشاط', 'عبارة البحث', 'كلمة البحث',
  'النص المرجعي', 'المهمة المرجعية', 'task name', 'search phrase', 'keyword', 'match phrase',
];
const FIELDS = Object.keys(FIELD_ALIASES) as TaxonomyField[];

interface HeaderMap {
  fields: Record<TaxonomyField, number>;
  matchPhrase: number;
}

function findHeaderMap(headers: unknown[]): HeaderMap | null {
  const fields = {} as Record<TaxonomyField, number>;

  for (const field of FIELDS) {
    fields[field] = -1;
    const aliases = FIELD_ALIASES[field].map(normalizeAr);
    for (let i = 0; i < headers.length; i++) {
      const header = normalizeAr(headers[i]);
      if (!header) continue;
      if (aliases.some((alias) => header === alias || (alias.length > 6 && header.includes(alias)))) {
        fields[field] = i;
        break;
      }
    }
  }

  if (!FIELDS.every((field) => fields[field] >= 0)) return null;

  const phraseAliases = MATCH_PHRASE_ALIASES.map(normalizeAr);
  let matchPhrase = -1;
  for (let i = 0; i < headers.length; i++) {
    const header = normalizeAr(headers[i]);
    if (header && phraseAliases.some((alias) => header === alias)) {
      matchPhrase = i;
      break;
    }
  }

  // Formula-compatible fallback: when the five output columns are contiguous
  // (W:AA), the search phrase is the cell immediately before them (V), even
  // when that header is blank or uses an unrecognized label.
  if (matchPhrase < 0) {
    const columns = FIELDS.map((field) => fields[field]).sort((a, b) => a - b);
    const contiguous = columns.every((column, index) => index === 0 || column === columns[index - 1] + 1);
    if (contiguous && columns[0] > 0) matchPhrase = columns[0] - 1;
  }

  return { fields, matchPhrase };
}

/**
 * Reads all taxonomy sheets. The optional match phrase is the reference text
 * searched for inside each task name, equivalent to SEARCH(Reference!V:V, task).
 * W:AA (the five classification fields) are copied from that same row.
 */
export function parseTaxonomySheets(sheets: SheetTable[]): TaxonomyParseResult {
  const expected = 'تصنيف النشاط، نوع النشاط، تفاصيل النشاط، النوع، اسم النوع';
  const records: TaxonomyRecord[] = [];
  const seen = new Set<string>();
  const usedSheets: string[] = [];

  for (const sheet of sheets) {
    const limit = Math.min(sheet.rows.length, 30);
    let sheetHasRecords = false;

    for (let headerRow = 0; headerRow < limit; headerRow++) {
      const mapping = findHeaderMap(sheet.rows[headerRow] ?? []);
      if (!mapping) continue;

      for (let rowIndex = headerRow + 1; rowIndex < sheet.rows.length; rowIndex++) {
        const row = sheet.rows[rowIndex] ?? [];
        const record: TaxonomyRecord = {
          matchPhrase: mapping.matchPhrase >= 0 ? cellText(row[mapping.matchPhrase]) : '',
          activityClassification: cellText(row[mapping.fields.activityClassification]),
          activityType: cellText(row[mapping.fields.activityType]),
          activityDetails: cellText(row[mapping.fields.activityDetails]),
          type: cellText(row[mapping.fields.type]),
          typeName: cellText(row[mapping.fields.typeName]),
        };

        if (!record.typeName) continue;
        const key = [
          normalizeAr(record.matchPhrase),
          ...FIELDS.map((field) => normalizeAr(record[field])),
        ].join('\u001f');
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(record);
        sheetHasRecords = true;
      }
    }

    if (sheetHasRecords) usedSheets.push(sheet.name);
  }

  if (records.length) return { ok: true, sheetName: usedSheets.join('، '), records };

  return {
    ok: false,
    error: 'مش لاقي شيت مرجعي مكتمل. لازم يحتوي على الأعمدة الخمسة: ' + expected + '.',
  };
}

const STOP_WORDS = new Set([
  'في', 'من', 'الى', 'علي', 'عن', 'مع', 'ثم', 'تم', 'يتم', 'قد', 'لقد',
  'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'الذين', 'هو', 'هي', 'هم', 'هن',
  'كان', 'كانت', 'يكون', 'تكون', 'حيث', 'خلال', 'بعد', 'قبل', 'ضمن', 'لدي',
  'بشأن', 'بهدف', 'بخصوص', 'بشكل', 'بما', 'عند', 'اثناء', 'نحو', 'حتى', 'بين',
  'او', 'كل', 'بعض', 'مهمه', 'المهمه', 'استماره', 'استمارات', 'نشاط', 'انشطه',
  'عمليه', 'العمليه', 'تنفيذ', 'القيام', 'المتعلقه', 'الخاصه',
]);

// Domain vocabulary bridges common wording differences in Egyptian operations.
const SYNONYM_GROUPS: { key: string; words: string[] }[] = [
  { key: 'aid', words: ['مساعده', 'مساعدات', 'معونه', 'معونات', 'اغاثه', 'اغاثي', 'اعانه', 'دعم', 'مسانده', 'اسناد', 'اغاثات'] },
  { key: 'deliver', words: ['توزيع', 'توزيعات', 'تسليم', 'تسليمات', 'صرف', 'ايصال', 'توصيل', 'تقديم', 'تسليمها'] },
  { key: 'food', words: ['غذاء', 'غذائي', 'غذائيه', 'اطعمه', 'طعام', 'وجبه', 'وجبات', 'سله غذائيه', 'مواد غذائيه'] },
  { key: 'medical', words: ['طبي', 'طبيه', 'صحي', 'صحيه', 'صحه', 'علاج', 'علاجي', 'اسعاف', 'اسعافات', 'تمريض', 'كشف', 'فحص', 'فحوصات', 'عياده', 'قافله', 'قوافل'] },
  { key: 'shelter', words: ['ايواء', 'مأوي', 'مأوى', 'مركز ايواء', 'استضافه', 'اقامه', 'اسكان', 'سكن'] },
  { key: 'evacuation', words: ['اخلاء', 'اجلاء', 'نقل', 'ترحيل', 'انقاذ', 'تحريك'] },
  { key: 'training', words: ['تدريب', 'تاهيل', 'تأهيل', 'دوره', 'دورات', 'ورشه', 'ورش', 'محاضره', 'تمرين', 'مناوره', 'محاكاه'] },
  { key: 'awareness', words: ['توعيه', 'تثقيف', 'توعوي', 'توعويه', 'ارشاد', 'تثقيفي'] },
  { key: 'volunteer', words: ['متطوع', 'متطوعين', 'تطوع', 'متطوعه', 'فرق تطوع'] },
  { key: 'clothing', words: ['ملابس', 'كساء', 'ملبوسات', 'بطانيه', 'بطاطين', 'اغطيه', 'غطاء'] },
  { key: 'water', words: ['مياه', 'ماء', 'مياه شرب', 'مياه صالحه', 'تنقيه'] },
  { key: 'incident', words: ['حادث', 'حوادث', 'اصطدام', 'تصادم', 'مرور', 'سير', 'طرق', 'مركبات'] },
  { key: 'logistics', words: ['لوجستي', 'لوجستيه', 'امداد', 'امدادات', 'تجهيز', 'اعداد', 'تحضير', 'مخازن', 'مخزون', 'توريد'] },
  { key: 'registration', words: ['تسجيل', 'حصر', 'استقبال', 'تسجيل بيانات', 'تحديث بيانات', 'رصد'] },
  { key: 'coordination', words: ['تنسيق', 'تنظيم', 'اداره', 'اداري', 'متابعه', 'اشراف'] },
  { key: 'safety', words: ['سلامه', 'امن', 'امان', 'وقايه', 'حمايه', 'حمايه مدنيه'] },
];

const SYNONYM_MAP = new Map<string, string>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group.words) SYNONYM_MAP.set(normalizeAr(word), group.key);
}

function lightStem(token: string): string {
  let value = token;

  if (/^(وال|بال|كال|فال|ولل|فلل)/.test(value) && value.length > 6) value = value.slice(3);
  else if (value.startsWith('لل') && value.length > 5) value = value.slice(2);
  else if (value.startsWith('ال') && value.length > 4) value = value.slice(2);
  else if (/^[وفبكل]/.test(value) && value.length > 4) value = value.slice(1);

  if (value.length > 5 && (value.endsWith('ات') || value.endsWith('ون') || value.endsWith('ين'))) {
    value = value.slice(0, -2);
  } else if (value.length > 5 && (value.endsWith('ها') || value.endsWith('هم') || value.endsWith('هن'))) {
    value = value.slice(0, -2);
  } else if (value.length > 4 && value.endsWith('ه')) {
    value = value.slice(0, -1);
  }
  return value;
}

function signature(token: string): string {
  const normalized = normalizeAr(token);
  const stemmed = lightStem(normalized);
  return SYNONYM_MAP.get(normalized) ?? SYNONYM_MAP.get(stemmed) ?? stemmed;
}

function tokenSet(value: string): Set<string> {
  const tokens = new Set<string>();
  for (const word of normalizeAr(value).split(' ')) {
    if (word.length < 2 || STOP_WORDS.has(word)) continue;
    const key = signature(word);
    if (key.length > 1 && !STOP_WORDS.has(key)) tokens.add(key);
  }
  return tokens;
}

function charGrams(value: string): Set<string> {
  const compact = normalizeAr(value).replace(/\s+/g, '');
  const grams = new Set<string>();
  if (compact.length < 3) {
    if (compact) grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - 3; i++) grams.add(compact.slice(i, i + 3));
  return grams;
}

function diceSimilarity(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const item of left) if (right.has(item)) overlap++;
  return (2 * overlap) / (left.size + right.size);
}

interface IndexedRecord {
  record: TaxonomyRecord;
  phraseTokens: Set<string>;
  fields: Record<TaxonomyField, Set<string>>;
  allTokens: Set<string>;
  phraseGrams: Set<string>;
  fieldTokens: Set<string>;
  normalizedPhrase: string;
}

function indexRecord(record: TaxonomyRecord): IndexedRecord {
  const fields = {} as Record<TaxonomyField, Set<string>>;
  for (const field of FIELDS) fields[field] = tokenSet(record[field]);

  const phraseTokens = tokenSet(record.matchPhrase);
  const allTokens = new Set<string>(phraseTokens);
  const fieldTokens = new Set<string>();
  for (const field of FIELDS) {
    for (const token of fields[field]) {
      allTokens.add(token);
      fieldTokens.add(token);
    }
  }

  return {
    record,
    phraseTokens,
    fields,
    allTokens,
    phraseGrams: charGrams(record.matchPhrase),
    fieldTokens,
    normalizedPhrase: normalizeAr(record.matchPhrase),
  };
}

function resultFor(record: TaxonomyRecord | null, score: number, status: ClassifiedTaskRow['status']): Omit<ClassifiedTaskRow, 'taskName'> {
  return {
    matchPhrase: record?.matchPhrase ?? '',
    activityClassification: record?.activityClassification ?? '',
    activityType: record?.activityType ?? '',
    activityDetails: record?.activityDetails ?? '',
    type: record?.type ?? '',
    typeName: record?.typeName ?? '',
    eventType: '',
    score: Number(score.toFixed(4)),
    status,
    matchedType: record?.typeName ?? '',
  };
}

/**
 * Reference-first local matching:
 * 1) Find reference phrases contained in the task name (SEARCH equivalent).
 * 2) Prefer the longest / most specific matching phrase.
 * 3) If none is contained, rank candidates by phrase-token coverage and Arabic
 *    fuzzy similarity; uncertain results remain blank rather than guessed.
 */
export function classifyTasks(taskNames: string[], taxonomy: TaxonomyRecord[]): ClassificationResult {
  const indexed = taxonomy.map(indexRecord);
  const phraseInverted = new Map<string, number[]>();
  const legacyInverted = new Map<string, number[]>();

  for (let i = 0; i < indexed.length; i++) {
    const entry = indexed[i];
    const index = entry.normalizedPhrase ? phraseInverted : legacyInverted;
    const tokens = entry.normalizedPhrase ? entry.phraseTokens : entry.allTokens;

    for (const token of tokens) {
      const list = index.get(token) ?? [];
      list.push(i);
      index.set(token, list);
    }
  }

  const uniqueResults = new Map<string, Omit<ClassifiedTaskRow, 'taskName'>>();

  for (const taskName of taskNames) {
    const normalizedTask = normalizeAr(taskName);
    if (!normalizedTask || uniqueResults.has(normalizedTask)) continue;

    const queryTokens = tokenSet(taskName);
    if (!queryTokens.size || !indexed.length) {
      uniqueResults.set(normalizedTask, resultFor(null, 0, 'unmatched'));
      continue;
    }

    const candidateIds = new Set<number>();
    for (const token of queryTokens) {
      for (const id of phraseInverted.get(token) ?? []) candidateIds.add(id);
      for (const id of legacyInverted.get(token) ?? []) candidateIds.add(id);
    }

    // The formula's SEARCH behavior: a reference phrase must occur inside the
    // task title. When several phrases occur, the longest one is most specific.
    const contained = Array.from(candidateIds)
      .filter((id) => indexed[id].normalizedPhrase.length >= 3 && normalizedTask.includes(indexed[id].normalizedPhrase))
      .sort((a, b) =>
        indexed[b].normalizedPhrase.length - indexed[a].normalizedPhrase.length ||
        indexed[b].phraseTokens.size - indexed[a].phraseTokens.size ||
        a - b
      );

    if (contained.length) {
      const best = indexed[contained[0]];
      uniqueResults.set(normalizedTask, resultFor(best.record, 1, 'matched'));
      continue;
    }

    const queryGrams = charGrams(taskName);
    const ranked = Array.from(candidateIds).map((id) => {
      const entry = indexed[id];
      let phraseOverlap = 0;
      for (const token of queryTokens) {
        if (entry.phraseTokens.has(token)) phraseOverlap++;
      }

      if (entry.phraseTokens.size) {
        let fieldOverlap = 0;
        for (const token of queryTokens) if (entry.fieldTokens.has(token)) fieldOverlap++;
        const phraseCoverage = phraseOverlap / entry.phraseTokens.size;
        const queryCoverage = phraseOverlap / queryTokens.size;
        const phraseSimilarity = diceSimilarity(queryGrams, entry.phraseGrams);
        const fieldCoverage = fieldOverlap / queryTokens.size;
        const score = Math.min(1,
          phraseCoverage * 0.62 +
          queryCoverage * 0.20 +
          phraseSimilarity * 0.13 +
          fieldCoverage * 0.05
        );
        return { entry, score, matchedTokens: phraseOverlap };
      }

      // Backwards-compatible path for reference sheets that contain only
      // the five classification fields and no task-name / search-phrase column.
      let numerator = 0;
      let denominator = 0;
      let matchedTokens = 0;
      for (const token of queryTokens) {
        denominator += 1;
        let bestFieldWeight = 0;
        if (entry.fields.typeName.has(token)) bestFieldWeight = 1.35;
        else if (entry.fields.activityDetails.has(token)) bestFieldWeight = 1.12;
        else if (entry.fields.type.has(token)) bestFieldWeight = 0.96;
        else if (entry.fields.activityType.has(token)) bestFieldWeight = 0.82;
        else if (entry.fields.activityClassification.has(token)) bestFieldWeight = 0.55;
        if (bestFieldWeight > 0) {
          numerator += bestFieldWeight / 1.35;
          matchedTokens++;
        }
      }
      const tokenScore = denominator ? numerator / denominator : 0;
      const charScore = Math.max(
        diceSimilarity(queryGrams, charGrams(entry.record.typeName)),
        diceSimilarity(queryGrams, charGrams(entry.record.activityType)) * 0.9,
        diceSimilarity(queryGrams, charGrams(entry.record.activityDetails)) * 0.82,
      );
      return { entry, score: tokenScore * 0.82 + charScore * 0.18, matchedTokens };
    }).sort((a, b) => b.score - a.score);

    const best = ranked[0];
    const secondScore = ranked[1]?.score ?? 0;
    const bestScore = best?.score ?? 0;
    const margin = bestScore - secondScore;
    const hasPhrase = Boolean(best?.entry.normalizedPhrase);
    const enoughEvidence = Boolean(best && best.matchedTokens >= (hasPhrase ? 2 : 1));

    const status: ClassifiedTaskRow['status'] =
      best && enoughEvidence && bestScore >= 0.58 && margin >= 0.06 ? 'matched' :
      best && enoughEvidence && bestScore >= 0.32 ? 'review' :
      'unmatched';

    uniqueResults.set(normalizedTask, resultFor(
      best && status !== 'unmatched' ? best.entry.record : null,
      bestScore,
      status,
    ));
  }

  const rows: ClassifiedTaskRow[] = taskNames.map((taskName) => ({
    taskName,
    ...(uniqueResults.get(normalizeAr(taskName)) ?? resultFor(null, 0, 'unmatched')),
  }));

  return {
    rows,
    matched: rows.filter((row) => row.status === 'matched').length,
    needsReview: rows.filter((row) => row.status === 'review').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
  };
}

export function toClassificationMatrix(result: ClassificationResult): (string | number)[][] {
  return [
    CLASSIFICATION_COLUMNS.map((column) => column.header),
    ...result.rows.map((row) => [
      row.activityClassification,
      row.activityType,
      row.activityDetails,
      row.type,
      row.typeName,
      '',
      row.taskName,
    ]),
  ];
}
