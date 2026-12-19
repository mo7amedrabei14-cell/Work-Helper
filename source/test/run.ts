import fs from 'node:fs';
import { detect } from '../src/tools/mission-sheet/rules';
import { transform, toMatrix, OUTPUT_COLUMNS } from '../src/tools/mission-sheet/transform';
import { buildWorkbook } from '../src/lib/excel';
import { SAMPLE_ROWS } from '../src/tools/mission-sheet/sample';

async function main() {
  const detection = detect(SAMPLE_ROWS);
  console.log('headerRow:', detection.headerRow, 'missing:', detection.missing);
  console.log('mapping:', JSON.stringify(detection.mapping));

  if (!detection.mapping) throw new Error('no mapping');

  const result = transform(SAMPLE_ROWS, detection.mapping);
  console.log('tasks:', result.tasks, 'services:', result.services, 'total:', result.total, 'skipped:', result.skipped);
  console.table(result.rows.slice(0, 4));

  const wb = await buildWorkbook({
    sheetName: 'المعالجة',
    columns: OUTPUT_COLUMNS,
    matrix: toMatrix(result),
  });
  const buffer = await wb.xlsx.writeBuffer();
  fs.writeFileSync('/tmp/out.xlsx', Buffer.from(buffer as ArrayBuffer));
  console.log('wrote /tmp/out.xlsx');

  const shifted: unknown[][] = [
    ['تقرير المهام', null, null, null, null],
    [],
    ['كود المهمة', 'اسم المهمة', 'تاريخ المهمة', 'عدد المستفيدين', 'تصنيف المستفيدين'],
    ['13925-1', 'مهمة أ', 45200, 12, 'توعية صحية'],
    ['13925-2', 'مهمة ب', '2026-01-05', 0, 'دعم نفسي'],
  ];
  const d2 = detect(shifted);
  console.log('shifted headerRow:', d2.headerRow, 'missing:', d2.missing, 'mapping:', JSON.stringify(d2.mapping));
  if (d2.mapping) {
    const r2 = transform(shifted, d2.mapping);
    console.log('shifted result:', JSON.stringify(r2.rows), 'skipped:', r2.skipped);
  }
}

main();
