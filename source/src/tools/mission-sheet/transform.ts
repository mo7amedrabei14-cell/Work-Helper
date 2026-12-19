import { cellText, formatDate, normalizeAr, parseNumber } from '../../lib/normalize';
import type { Mapping } from './rules';

export interface OutRow {
  room: string;
  service: string;
  count: number | '';
  name: string;
  date: string;
}

export interface Result {
  rows: OutRow[];
  tasks: number;
  services: number;
  total: number;
  skipped: number;
}

export const OUTPUT_COLUMNS = [
  { header: 'كود الغرفة', key: 'room', width: 20 },
  { header: '', key: 'separator', width: 4 },
  { header: 'نوع الخدمة', key: 'service', width: 22 },
  { header: 'عدد المستفيدين', key: 'count', width: 14 },
  { header: 'اسم المهمة', key: 'name', width: 58 },
  { header: 'تاريخ المهمة', key: 'date', width: 14 },
] as const;

/**
 * One source row (a mission) becomes one output row per valid service.
 * A valid service must have a non-empty category and a positive beneficiary
 * count. If the mission has no valid services, keep the mission as one row
 * with an empty service and beneficiary-count cell.
 *
 * Task code and mission name are copied as-is; the date is normalised to
 * dd/mm/yyyy. The intentionally blank second output column is retained to
 * match the target workbook layout.
 */
export function transform(rows: unknown[][], mapping: Mapping): Result {
  const out: OutRow[] = [];
  const tasks = new Set<string>();
  let skipped = 0;

  for (let r = mapping.headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const code = cellText(row[mapping.code]);
    const name = cellText(row[mapping.name]);
    const date = formatDate(row[mapping.date]);

    if (!code && !name) continue;

    const taskKey = code || name;
    if (taskKey) tasks.add(taskKey);

    // Same service listed twice inside one row is one service: sum it.
    const merged = new Map<string, { service: string; count: number }>();

    for (const pair of mapping.pairs) {
      if (pair.cnt < 0) continue;
      const service = cellText(row[pair.cat]);
      if (!service) continue;

      const count = parseNumber(row[pair.cnt]);
      if (count == null || count <= 0) {
        skipped += 1;
        continue;
      }

      const key = normalizeAr(service);
      const existing = merged.get(key);
      if (existing) existing.count += count;
      else merged.set(key, { service, count });
    }

    if (merged.size === 0) {
      out.push({
        room: code,
        service: '',
        count: '',
        name,
        date,
      });
      continue;
    }

    for (const value of merged.values()) {
      out.push({
        room: code,
        service: value.service,
        count: value.count,
        name,
        date,
      });
    }
  }

  return {
    rows: out,
    tasks: tasks.size,
    services: out.filter((row) => row.service !== '').length,
    total: out.reduce((sum, row) => sum + (typeof row.count === 'number' ? row.count : 0), 0),
    skipped,
  };
}

export function toMatrix(result: Result): (string | number)[][] {
  return [
    OUTPUT_COLUMNS.map((c) => c.header),
    ...result.rows.map((r) => [r.room, '', r.service, r.count, r.name, r.date]),
  ];
}
