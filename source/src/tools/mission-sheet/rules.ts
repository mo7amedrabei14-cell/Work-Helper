import { normalizeAr } from '../../lib/normalize';

// Header patterns. Every pattern is normalised with the same function the
// headers go through, so ة/ه and أ/ا differences never matter.
const P = {
  code: ['كود المهم', 'رقم المهم', 'كود المهمه', 'كود الغرفه', 'mission code', 'task code'],
  date: ['تاريخ المهم', 'تاريخ العمليه', 'التاريخ', 'task date'],
  name: ['اسم المهم', 'مسمي المهم', 'وصف المهم', 'task name'],
  cat: ['تصنيف المستفيد', 'تصنيف المستفدين', 'نوع الخدمه', 'تصنيف الخدمه', 'الخدمه المقدمه'],
  cnt: ['عدد المستفيد', 'اجمالي المستفيد', 'عدد الحالات', 'عدد الافراد'],
};

const N = Object.fromEntries(
  Object.entries(P).map(([k, list]) => [k, list.map(normalizeAr)])
) as Record<keyof typeof P, string[]>;

export type Field = keyof typeof P;

export function matches(header: string, field: Field): boolean {
  const h = normalizeAr(header);
  if (!h) return false;
  return N[field].some((p) => h.includes(p));
}

export interface Mapping {
  headerRow: number;
  code: number;
  date: number;
  name: number;
  pairs: { cat: number; cnt: number }[];
}

export interface Detection {
  mapping: Mapping | null;
  headerRow: number;
  headers: string[];
  missing: string[];
}

/** Finds the header row by scoring the first 12 rows. */
export function detect(rows: unknown[][]): Detection {
  const limit = Math.min(rows.length, 12);
  let bestRow = -1;
  let bestScore = 0;

  for (let i = 0; i < limit; i++) {
    const cells = rows[i] ?? [];
    let score = 0;
    for (const c of cells) {
      const h = normalizeAr(c);
      if (!h) continue;
      if (matches(h, 'code') || matches(h, 'date') || matches(h, 'name')) score += 1;
      if (matches(h, 'cat')) score += 2;
      if (matches(h, 'cnt')) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestRow = i;
    }
  }

  // The three mission fields are enough. A Beneficiary sheet may contain
  // missions without any service/beneficiary columns filled in.
  if (bestRow < 0 || bestScore < 3) {
    return { mapping: null, headerRow: -1, headers: [], missing: ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة'] };
  }

  const headers = (rows[bestRow] ?? []).map((c) => String(c ?? '').trim());
  const idx = { code: -1, date: -1, name: -1 };
  headers.forEach((h, i) => {
    if (idx.code < 0 && matches(h, 'code')) idx.code = i;
    else if (idx.date < 0 && matches(h, 'date')) idx.date = i;
    else if (idx.name < 0 && matches(h, 'name')) idx.name = i;
  });

  const cats: number[] = [];
  const cnts: number[] = [];
  headers.forEach((h, i) => {
    if (matches(h, 'cat')) cats.push(i);
    else if (matches(h, 'cnt')) cnts.push(i);
  });

  const used = new Set<number>();
  const pairs: { cat: number; cnt: number }[] = [];
  for (const c of cats) {
    let j = cnts.find((x) => x > c && !used.has(x));
    if (j == null) j = [...cnts].reverse().find((x) => x < c && !used.has(x));
    if (j == null) pairs.push({ cat: c, cnt: -1 });
    else {
      used.add(j);
      pairs.push({ cat: c, cnt: j });
    }
  }

  const missing: string[] = [];
  if (idx.code < 0) missing.push('كود المهمة');
  if (idx.date < 0) missing.push('تاريخ المهمة');
  if (idx.name < 0) missing.push('اسم المهمة');

  const mapping: Mapping = { headerRow: bestRow, code: idx.code, date: idx.date, name: idx.name, pairs };
  return { mapping: missing.length ? null : mapping, headerRow: bestRow, headers, missing };
}
