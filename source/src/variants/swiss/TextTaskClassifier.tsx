import { useEffect, useMemo, useState } from 'react';
import taxonomyWorkbookUrl from '../../tools/task-classifier/التصنيفات.xlsx?url';
import { readSheets, writeXlsx } from '../../lib/excel';
import {
  CLASSIFICATION_COLUMNS,
  parseTaxonomySheets,
  toClassificationMatrix,
  type ClassificationResult,
  type TaxonomyRecord,
} from '../../tools/task-classifier/classify';
import { classifyTasksSemantically } from '../../tools/task-classifier/semantic';

export default function TextTaskClassifier() {
  const [taskText, setTaskText] = useState('');
  const [taxonomy, setTaxonomy] = useState<TaxonomyRecord[] | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const [loadingReference, setLoadingReference] = useState(true);
  const [working, setWorking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [result, setResult] = useState<ClassificationResult | null>(null);
  const [error, setError] = useState('');

  const taskNames = useMemo(
    () => taskText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    [taskText],
  );

  useEffect(() => {
    let cancelled = false;

    const loadReference = async () => {
      setLoadingReference(true);
      try {
        const response = await fetch(taxonomyWorkbookUrl);
        if (!response.ok) throw new Error('Reference workbook could not be fetched');

        const bytes = await response.arrayBuffer();
        const file = new File([bytes], 'التصنيفات.xlsx', {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const parsed = parseTaxonomySheets(await readSheets(file));
        if (!parsed.ok) throw new Error(parsed.error);

        if (!cancelled) {
          setTaxonomy(parsed.records);
          setTaxonomyError('');
        }
      } catch {
        if (!cancelled) {
          setTaxonomyError('مش قادرين نقرأ ملف التصنيفات المدمج. راجع نسخة المرجع في التطبيق.');
        }
      } finally {
        if (!cancelled) setLoadingReference(false);
      }
    };

    void loadReference();
    return () => { cancelled = true; };
  }, []);

  const classify = async () => {
    setError('');
    setResult(null);

    if (!taskNames.length) {
      setError('الصق أسماء المهام، كل مهمة في سطر منفصل.');
      return;
    }
    if (!taxonomy?.length) {
      setError(taxonomyError || 'ملف التصنيفات لسه مش جاهز.');
      return;
    }

    setWorking(true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      setResult(await classifyTasksSemantically(taskNames, taxonomy));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      setError(reason.includes('SEMANTIC_MODEL_LOAD_FAILED')
        ? 'تنزيل نموذج الفهم الدلالي لم يكتمل. اتأكد من اتصال الإنترنت في أول تشغيل؛ أسماء المهام نفسها لا يتم رفعها لأي API.'
        : 'حصلت مشكلة أثناء التصنيف الدلالي. راجع النص وحاول تاني.');
    } finally {
      setWorking(false);
    }
  };

  const download = async () => {
    if (!result) return;
    setDownloading(true);
    setError('');
    try {
      await writeXlsx({
        sheetName: 'المهام المصنفة',
        columns: CLASSIFICATION_COLUMNS,
        matrix: toClassificationMatrix(result),
        fileName: 'المهام_المصنفة_نصياً.xlsx',
      });
    } catch {
      setError('ملف التصنيف مش اتعمل. حاول التنزيل مرة تانية.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="w-text-classifier" dir="rtl">
      <div className="w-text-reference" role="status" aria-live="polite">
        <span className={'w-text-dot' + (taxonomy ? ' ready' : '')} />
        {loadingReference
          ? 'بنجهز ملف التصنيفات المرجعي…'
          : taxonomy
            ? 'ملف التصنيفات جاهز · ' + taxonomy.length.toLocaleString('ar-EG') + ' مرجع'
            : taxonomyError}
      </div>

      <label className="w-text-label" htmlFor="task-names-input">أسماء المهام</label>
      <textarea
        id="task-names-input"
        className="w-text-input"
        value={taskText}
        onChange={(event) => {
          setTaskText(event.target.value);
          setResult(null);
          setError('');
        }}
        placeholder={'الصق أسماء المهام هنا…\nكل مهمة في سطر منفصل، وسيتم الحفاظ على الترتيب والتكرارات.'}
        spellCheck={false}
        dir="rtl"
      />

      <div className="w-text-meta">
        <span>{taskNames.length.toLocaleString('ar-EG')} مهمة</span>
        <span>كل سطر = مهمة واحدة</span>
      </div>

      <div className="w-text-actions">
        <button
          type="button"
          className="w-cta"
          onClick={classify}
          disabled={working || loadingReference || !taxonomy}
        >
          {working ? 'بنصنف المهام…' : 'تصنيف المهام'}
          <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6" /></svg></b>
        </button>

        {result && (
          <button
            type="button"
            className="w-cta w-cta-secondary"
            onClick={download}
            disabled={downloading}
          >
            {downloading ? 'بيجهز الملف…' : 'تحميل المهام المصنفة'}
            <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" /></svg></b>
          </button>
        )}
      </div>

      {result && (
        <div className="w-text-summary" role="status" aria-live="polite">
          <span><b>{result.rows.length.toLocaleString('ar-EG')}</b> إجمالي المهام</span>
          <span><b>{result.matched.toLocaleString('ar-EG')}</b> تصنيف بثقة عالية</span>
          <span><b>{result.needsReview.toLocaleString('ar-EG')}</b> اقتراحات للمراجعة</span>
          <span><b>{result.unmatched.toLocaleString('ar-EG')}</b> بدون تطابق</span>
        </div>
      )}

      {error && <p className="w-text-error" role="alert">{error}</p>}
      <p className="w-text-note">المعالجة والتصنيف بيتموا محليًا في المتصفح، من غير رفع أسماء المهام لأي سيرفر.</p>
    </div>
  );
}
