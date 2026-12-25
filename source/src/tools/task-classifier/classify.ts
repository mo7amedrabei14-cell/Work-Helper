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

type TaxonomyField = keyof TaxonomyRecord;

const FIELD_ALIASES: Record<TaxonomyField, string[]> = {
  activityClassification: ['تصنيف النشاط', 'activity classification', 'activity category'],
  activityType: ['نوع النشاط', 'activity type'],
  activityDetails: ['تفاصيل النشاط', 'وصف النشاط', 'activity details', 'activity description'],
  type: ['النوع', 'classification type'],
  typeName: ['اسم النوع', 'اسم نوع النشاط', 'اسم التصنيف', 'type name', 'classification name'],
};

const FIELDS = Object.keys(FIELD_ALIASES) as TaxonomyField[];

function findHeaderMap(headers: unknown[]): Record<TaxonomyField, number> | null {
  const map = {} as Record<TaxonomyField, number>;

  for (const field of FIELDS) {
    map[field] = -1;
    const aliases = FIELD_ALIASES[field].map(normalizeAr);
    for (let i = 0; i < headers.length; i++) {
      const header = normalizeAr(headers[i]);
      if (!header) continue;
      if (aliases.some((alias) => header === alias || (alias.length > 6 && header.includes(alias)))) {
        map[field] = i;
        break;
      }
    }
  }

  return FIELDS.every((field) => map[field] >= 0) ? map : null;
}

/** Finds the five taxonomy columns in any worksheet; event type is deliberately ignored. */
export function parseTaxonomySheets(sheets: SheetTable[]): TaxonomyParseResult {
  const expected = 'تصنيف النشاط، نوع النشاط، تفاصيل النشاط، النوع، اسم النوع';

  for (const sheet of sheets) {
    const limit = Math.min(sheet.rows.length, 30);

    for (let headerRow = 0; headerRow < limit; headerRow++) {
      const mapping = findHeaderMap(sheet.rows[headerRow] ?? []);
      if (!mapping) continue;

      const records: TaxonomyRecord[] = [];
      const seen = new Set<string>();

      for (let rowIndex = headerRow + 1; rowIndex < sheet.rows.length; rowIndex++) {
        const row = sheet.rows[rowIndex] ?? [];
        const record: TaxonomyRecord = {
          activityClassification: cellText(row[mapping.activityClassification]),
          activityType: cellText(row[mapping.activityType]),
          activityDetails: cellText(row[mapping.activityDetails]),
          type: cellText(row[mapping.type]),
          typeName: cellText(row[mapping.typeName]),
        };

        if (!record.typeName) continue;
        const key = FIELDS.map((field) => normalizeAr(record[field])).join('\u001f');
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(record);
      }

      if (records.length) return { ok: true, sheetName: sheet.name, records };
    }
  }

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
  'او', 'كل', 'بعض', 'مهمه', 'المهمه', 'نشاط', 'انشطه', 'عمليه', 'العمليه',
  'تنفيذ', 'القيام', 'المتعلقه', 'الخاصه',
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

  // Strip attached conjunctions/prepositions together with the definite article:
  // والـ، بالـ، كالـ، فالـ، وللـ، فللـ، للـ. This is common in Arabic task titles.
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

const FIELD_WEIGHTS: Record<TaxonomyField, number> = {
  activityClassification: 0.55,
  activityType: 0.82,
  activityDetails: 1.12,
  type: 0.96,
  typeName: 1.35,
};

interface IndexedRecord {
  record: TaxonomyRecord;
  fields: Record<TaxonomyField, Set<string>>;
  allTokens: Set<string>;
  typeNameGrams: Set<string>;
  activityTypeGrams: Set<string>;
  detailsGrams: Set<string>;
  normalizedName: string;
}

function indexRecord(record: TaxonomyRecord): IndexedRecord {
  const fields = {} as Record<TaxonomyField, Set<string>>;
  for (const field of FIELDS) fields[field] = tokenSet(record[field]);

  const allTokens = new Set<string>();
  for (const field of FIELDS) {
    for (const token of fields[field]) allTokens.add(token);
  }

  return {
    record,
    fields,
    allTokens,
    typeNameGrams: charGrams(record.typeName),
    activityTypeGrams: charGrams(record.activityType),
    detailsGrams: charGrams(record.activityDetails),
    normalizedName: normalizeAr(record.typeName),
  };
}

/**
 * Local semantic-style matching: Arabic normalization, domain synonyms,
 * light stemming, field-weighted TF-IDF-like scoring and fuzzy character
 * similarity. It does not call a server or an external AI model.
 */
export function classifyTasks(taskNames: string[], taxonomy: TaxonomyRecord[]): ClassificationResult {
  const indexed = taxonomy.map(indexRecord);
  const documentFrequency = new Map<string, number>();

  for (const entry of indexed) {
    for (const token of entry.allTokens) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [token, frequency] of documentFrequency) {
    idf.set(token, Math.log(1 + (indexed.length + 0.5) / (frequency + 0.5)));
  }

  const inverted = new Map<string, number[]>();
  for (let i = 0; i < indexed.length; i++) {
    for (const token of indexed[i].allTokens) {
      const list = inverted.get(token) ?? [];
      list.push(i);
      inverted.set(token, list);
    }
  }

  const uniqueResults = new Map<string, Omit<ClassifiedTaskRow, 'taskName'>>();
  for (const taskName of taskNames) {
    const normalizedTask = normalizeAr(taskName);
    if (!normalizedTask || uniqueResults.has(normalizedTask)) continue;

    const queryTokens = tokenSet(taskName);
    if (!queryTokens.size || !indexed.length) {
      uniqueResults.set(normalizedTask, {
        activityClassification: '', activityType: '', activityDetails: '', type: '',
        typeName: '', eventType: '', score: 0, status: 'unmatched', matchedType: '',
      });
      continue;
    }

    const candidateIds = new Set<number>();
    for (const token of queryTokens) {
      for (const id of inverted.get(token) ?? []) candidateIds.add(id);
    }

    const queryGrams = charGrams(taskName);
    const ranked = Array.from(candidateIds).map((id) => {
      const entry = indexed[id];
      let numerator = 0;
      let denominator = 0;
      let matchedTokens = 0;

      for (const token of queryTokens) {
        const weight = idf.get(token) ?? 1;
        denominator += weight;
        let bestFieldWeight = 0;
        for (const field of FIELDS) {
          if (entry.fields[field].has(token)) bestFieldWeight = Math.max(bestFieldWeight, FIELD_WEIGHTS[field]);
        }
        if (bestFieldWeight > 0) {
          numerator += weight * (bestFieldWeight / 1.35);
          matchedTokens++;
        }
      }

      const tokenScore = denominator ? numerator / denominator : 0;
      const nameSimilarity = diceSimilarity(queryGrams, entry.typeNameGrams);
      const activitySimilarity = diceSimilarity(queryGrams, entry.activityTypeGrams) * 0.9;
      const detailsSimilarity = diceSimilarity(queryGrams, entry.detailsGrams) * 0.82;
      const charScore = Math.max(nameSimilarity, activitySimilarity, detailsSimilarity);
      const exactName = normalizedTask === entry.normalizedName;
      const score = exactName ? 1 : Math.min(1, tokenScore * 0.82 + charScore * 0.18);

      return { entry, score, matchedTokens };
    }).sort((a, b) => b.score - a.score);

    const best = ranked[0];
    const secondScore = ranked[1]?.score ?? 0;
    const bestScore = best?.score ?? 0;
    const margin = bestScore - secondScore;

    const status: ClassifiedTaskRow['status'] =
      best && bestScore >= 0.60 && margin >= 0.075 && best.matchedTokens >= 1 ? 'matched' :
      best && bestScore >= 0.30 ? 'review' :
      'unmatched';

    const record = best && status !== 'unmatched' ? best.entry.record : null;
    uniqueResults.set(normalizedTask, {
      activityClassification: record?.activityClassification ?? '',
      activityType: record?.activityType ?? '',
      activityDetails: record?.activityDetails ?? '',
      type: record?.type ?? '',
      typeName: record?.typeName ?? '',
      eventType: '',
      score: Number(bestScore.toFixed(4)),
      status,
      matchedType: record?.typeName ?? '',
    });
  }

  const rows: ClassifiedTaskRow[] = taskNames.map((taskName) => ({
    taskName,
    ...(uniqueResults.get(normalizeAr(taskName)) ?? {
      activityClassification: '', activityType: '', activityDetails: '', type: '',
      typeName: '', eventType: '', score: 0, status: 'unmatched' as const, matchedType: '',
    }),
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
