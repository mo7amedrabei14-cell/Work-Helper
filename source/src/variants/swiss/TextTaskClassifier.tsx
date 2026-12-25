import { useEffect, useMemo, useRef, useState } from 'react';
import taxonomyWorkbookUrl from '../../tools/task-classifier/التصنيفات.xlsx?url';
import { writeXlsx } from '../../lib/excel';
import {
  CLASSIFICATION_COLUMNS,
  toClassificationMatrix,
  type ClassificationResult,
  type TaxonomyRecord,
  type TaxonomyParseResult,
} from '../../tools/task-classifier/classify';

type ModelProgress = {
  phase: 'starting' | 'downloading' | 'ready' | 'error';
  progress: number | null;
  file?: string;
  loaded?: number;
  total?: number;
  message?: string;
};

type SemanticWorkerResponse =
  | { type: 'progress'; progress: ModelProgress }
  | { type: 'ready' }
  | { type: 'result'; result: ClassificationResult }
  | { type: 'work-progress'; progress: { stage: 'matching' | 'embedding'; done: number; total: number } }
  | { type: 'error'; message: string };

const INITIAL_MODEL_PROGRESS: ModelProgress = {
  phase: 'starting',
  progress: null,
  message: 'بنجهز نموذج الفهم الدلالي',
};

function formatBytes(value?: number): string {
  if (!value || !Number.isFinite(value)) return '';
  return value >= 1024 * 1024
    ? (value / (1024 * 1024)).toFixed(1) + ' MB'
    : Math.round(value / 1024) + ' KB';
}

function modelStatusText(status: ModelProgress): string {
  if (status.phase === 'ready') return 'نموذج الفهم الدلالي جاهز على جهازك';
  if (status.phase === 'error') return 'تعذر تحميل نموذج الفهم الدلالي';
  if (status.phase === 'downloading') {
    const percent = status.progress == null ? '' : ' · ' + Math.round(status.progress) + '%';
    const size = status.loaded && status.total
      ? ' · ' + formatBytes(status.loaded) + ' / ' + formatBytes(status.total)
      : '';
    return 'جارٍ تنزيل نموذج الفهم الدلالي' + percent + size;
  }
  return status.message || 'بنجهز نموذج الفهم الدلالي';
}

export default function TextTaskClassifier() {
  const [taskText, setTaskText] = useState('');
  const [taxonomy, setTaxonomy] = useState<TaxonomyRecord[] | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const [loadingReference, setLoadingReference] = useState(true);
  const [modelStatus, setModelStatus] = useState<ModelProgress>(INITIAL_MODEL_PROGRESS);
  const [working, setWorking] = useState(false);
  const [workProgress, setWorkProgress] = useState<{ stage: 'matching' | 'embedding'; done: number; total: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [result, setResult] = useState<ClassificationResult | null>(null);
  const [error, setError] = useState('');
  const semanticWorkerRef = useRef<Worker | null>(null);

  const taskNames = useMemo(
    () => taskText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    [taskText],
  );

  // The model initializes and downloads as soon as this page opens, in a worker.
  // It no longer waits for the first classification click and does not block React.
  useEffect(() => {
    const worker = new Worker(
      new URL('../../tools/task-classifier/semantic.worker.ts', import.meta.url),
      { type: 'module' },
    );
    semanticWorkerRef.current = worker;

    worker.onmessage = (event: MessageEvent<SemanticWorkerResponse>) => {
      const message = event.data;
      if (message.type === 'progress') {
        setModelStatus(message.progress);
        return;
      }
      if (message.type === 'ready') {
        setModelStatus({ phase: 'ready', progress: 100, message: 'النموذج جاهز' });
        return;
      }
      if (message.type === 'work-progress') {
        setWorkProgress(message.progress);
        return;
      }
      if (message.type === 'result') {
        setResult(message.result);
        setWorking(false);
        setWorkProgress(null);
        return;
      }
      if (message.type === 'error') {
        const modelFailed = message.message.includes('SEMANTIC_MODEL_LOAD_FAILED');
        if (modelFailed) {
          setModelStatus({
            phase: 'error',
            progress: null,
            message: 'تعذر تنزيل أو تهيئة النموذج. راجع اتصال الإنترنت ثم أعد المحاولة.',
          });
        } else {
          setError('حصلت مشكلة أثناء التصنيف الدلالي. حاول تاني.');
        }
        setWorking(false);
        setWorkProgress(null);
      }
    };

    worker.onerror = () => {
      setModelStatus({
        phase: 'error',
        progress: null,
        message: 'تعذر تشغيل محرك التصنيف في الخلفية. حدّث الصفحة وحاول تاني.',
      });
      setWorking(false);
      setWorkProgress(null);
    };

    worker.postMessage({ type: 'prepare' });

    return () => {
      worker.terminate();
      semanticWorkerRef.current = null;
    };
  }, []);

  // Read and parse the reference workbook in a separate worker so opening this
  // page does not pause the interface while SheetJS processes the XLSX file.
  useEffect(() => {
    let cancelled = false;
    const worker = new Worker(
      new URL('../../tools/task-classifier/taxonomy.worker.ts', import.meta.url),
      { type: 'module' },
    );

    worker.onmessage = (event: MessageEvent<TaxonomyParseResult>) => {
      if (cancelled) return;
      const parsed = event.data;
      if (parsed.ok) {
        setTaxonomy(parsed.records);
        setTaxonomyError('');
      } else {
        setTaxonomyError(parsed.error);
      }
      setLoadingReference(false);
      worker.terminate();
    };

    worker.onerror = () => {
      if (cancelled) return;
      setTaxonomyError('مش قادرين نقرأ ملف التصنيفات المدمج. راجع نسخة المرجع في التطبيق.');
      setLoadingReference(false);
      worker.terminate();
    };

    const loadReference = async () => {
      try {
        const response = await fetch(taxonomyWorkbookUrl);
        if (!response.ok) throw new Error('Reference workbook could not be fetched');
        const bytes = await response.arrayBuffer();
        if (!cancelled) worker.postMessage(bytes, [bytes]);
      } catch {
        if (!cancelled) {
          setTaxonomyError('مش قادرين نقرأ ملف التصنيفات المدمج. راجع نسخة المرجع في التطبيق.');
          setLoadingReference(false);
          worker.terminate();
        }
      }
    };

    void loadReference();
    return () => {
      cancelled = true;
      worker.terminate();
    };
  }, []);

  const retryModel = () => {
    if (!semanticWorkerRef.current) return;
    setModelStatus(INITIAL_MODEL_PROGRESS);
    setError('');
    semanticWorkerRef.current.postMessage({ type: 'prepare' });
  };

  const classify = () => {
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
    if (modelStatus.phase !== 'ready') {
      setError('استنى لحد ما نموذج الفهم الدلالي يجهز.');
      return;
    }
    if (!semanticWorkerRef.current) {
      setError('محرك التصنيف مش شغال. حدّث الصفحة وحاول تاني.');
      return;
    }

    setWorking(true);
    setWorkProgress({ stage: 'matching', done: 0, total: taskNames.length });
    semanticWorkerRef.current.postMessage({
      type: 'classify',
      taskNames,
      taxonomy,
    });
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

  const workPercent = workProgress && workProgress.total > 0
    ? Math.min(100, Math.round((workProgress.done / workProgress.total) * 100))
    : 0;
  const workLabel = workProgress?.stage === 'embedding'
    ? 'تحويل المرشحين إلى تمثيل دلالي'
    : 'البحث عن العبارات المرجعية وترتيب المرشحين';

  const canClassify = !working &&
    !loadingReference &&
    Boolean(taxonomy?.length) &&
    modelStatus.phase === 'ready';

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

      <div className="w-text-model-status" role="status" aria-live="polite">
        <div className="w-text-model-line">
          <span className={'w-text-dot' + (modelStatus.phase === 'ready' ? ' ready' : modelStatus.phase === 'error' ? ' error' : '')} />
          <span>{modelStatusText(modelStatus)}</span>
          {modelStatus.phase === 'error' && (
            <button type="button" className="w-text-retry" onClick={retryModel}>إعادة المحاولة</button>
          )}
        </div>
        {modelStatus.phase === 'downloading' && modelStatus.progress != null && (
          <div className="w-text-progress" aria-label="تقدم تنزيل النموذج">
            <span style={{ width: Math.max(0, Math.min(100, modelStatus.progress)) + '%' }} />
          </div>
        )}
      </div>

      {working && (
        <div className="w-text-model-status" role="status" aria-live="polite">
          <div className="w-text-model-line">
            <span>{workLabel}</span>
            <span>{workProgress?.done ?? 0} / {workProgress?.total ?? taskNames.length}</span>
          </div>
          <div className="w-text-progress" aria-label="تقدم تصنيف المهام">
            <span style={{ width: workPercent + '%' }} />
          </div>
        </div>
      )}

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
          disabled={!canClassify}
        >
          {working ? 'بنصنف المهام…' : modelStatus.phase !== 'ready' ? 'بنجهز محرك التصنيف…' : 'تصنيف المهام'}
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
