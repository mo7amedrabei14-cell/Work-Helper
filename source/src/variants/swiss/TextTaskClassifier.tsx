import { useEffect, useMemo, useRef, useState } from 'react';
import taxonomyWorkbookUrl from '../../tools/task-classifier/التصنيفات.xlsx?url';
import { writeXlsx } from '../../lib/excel';
import {
  CLASSIFICATION_COLUMNS,
  getUncertainWorksheetRows,
  toClassificationMatrix,
  type ClassificationResult,
  type TaxonomyRecord,
  type TaxonomyParseResult,
} from '../../tools/task-classifier/classify';
import type { LocalAiConnectionStatus } from '../../tools/task-classifier/ollama';

type ModelProgress = {
  phase: 'starting' | 'downloading' | 'ready' | 'error';
  progress: number | null;
  file?: string;
  loaded?: number;
  total?: number;
  message?: string;
};

type TaxonomyWorkerResponse =
  | { type: 'status'; stage: 'reading' | 'converting'; sheet?: string; index?: number; total?: number }
  | { type: 'result'; result: TaxonomyParseResult };

type SemanticWorkerResponse =
  | { type: 'progress'; progress: ModelProgress }
  | { type: 'ready' }
  | { type: 'result'; result: ClassificationResult }
  | { type: 'work-progress'; progress: { stage: 'matching' | 'reference-cache' | 'reference-index' | 'embedding' | 'reasoning'; done: number; total: number } }
  | { type: 'local-ai-status'; status: LocalAiConnectionStatus }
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
  const [referenceStatus, setReferenceStatus] = useState('بنحمّل ملف التصنيفات المرجعي…');
  const [modelStatus, setModelStatus] = useState<ModelProgress>(INITIAL_MODEL_PROGRESS);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiConnectionStatus>({
    phase: 'offline',
    model: 'qwen3.5:9b',
    message: 'جارٍ التحقق من مساعد Qwen المحلي…',
  });
  const [working, setWorking] = useState(false);
  const [workProgress, setWorkProgress] = useState<{ stage: 'matching' | 'reference-cache' | 'reference-index' | 'embedding' | 'reasoning'; done: number; total: number } | null>(null);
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
      if (message.type === 'local-ai-status') {
        setLocalAiStatus(message.status);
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

  // Read and parse the reference workbook in a worker with visible stages
  // and a timeout, so a stalled request never leaves an endless loading label.
  useEffect(() => {
    let cancelled = false;
    let finished = false;
    const controller = new AbortController();
    const worker = new Worker(
      new URL('../../tools/task-classifier/taxonomy.worker.ts', import.meta.url),
      { type: 'module' },
    );

    const fail = (message: string) => {
      if (cancelled || finished) return;
      finished = true;
      window.clearTimeout(timeout);
      controller.abort();
      setTaxonomyError(message);
      setLoadingReference(false);
      worker.terminate();
    };

    const timeout = window.setTimeout(() => {
      fail('تحميل أو قراءة ملف التصنيفات استغرق وقتًا أطول من الطبيعي. حدّث الصفحة؛ لو تكررت المشكلة راجع اتصالك وملف المرجع المنشور.');
    }, 20000);

    worker.onmessage = (event: MessageEvent<TaxonomyWorkerResponse>) => {
      if (cancelled || finished) return;
      const message = event.data;

      if (message.type === 'status') {
        setReferenceStatus(message.stage === 'reading'
          ? 'تم تحميل الملف · جارٍ فتح ملف Excel…'
          : 'جارٍ قراءة ورقة ' + (message.sheet || '') + ' · ' + (message.index || 0) + ' / ' + (message.total || 0));
        return;
      }

      finished = true;
      window.clearTimeout(timeout);
      if (message.result.ok) {
        setTaxonomy(message.result.records);
        setTaxonomyError('');
        setReferenceStatus('ملف التصنيفات جاهز');
      } else {
        setTaxonomyError(message.result.error);
      }
      setLoadingReference(false);
      worker.terminate();
    };

    worker.onerror = () => {
      fail('تعذر تشغيل قارئ ملف التصنيفات في الخلفية. حدّث الصفحة وحاول تاني.');
    };

    const loadReference = async () => {
      try {
        setReferenceStatus('بنحمّل ملف التصنيفات المرجعي…');
        const response = await fetch(taxonomyWorkbookUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength < 100) throw new Error('الملف المستلم فارغ أو غير صالح');
        if (!cancelled && !finished) {
          setReferenceStatus('تم تحميل ' + formatBytes(bytes.byteLength) + ' · جارٍ تحليل الملف…');
          worker.postMessage({ type: 'parse', bytes }, [bytes]);
        }
      } catch (error) {
        if (!cancelled && !finished) {
          fail('تعذر تحميل ملف التصنيفات المرجعي: ' + (error instanceof Error ? error.message : String(error)));
        }
      }
    };

    void loadReference();
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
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
    if (localAiStatus.phase !== 'ready') {
      setError('مساعد التصنيف المحلي Qwen3.5 9B غير متصل. نفّذ إعداد الربط المحلي مرة واحدة ثم أعد فتح الصفحة.');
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
        highlightRows: getUncertainWorksheetRows(result),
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
  const workLabel = workProgress?.stage === 'reasoning'
    ? 'مراجعة الحالات غير المؤكدة بواسطة Qwen3.5 9B محليًا'
    : workProgress?.stage === 'reference-cache'
    ? 'تحميل الفهرس الدلالي المحفوظ من قاعدة البيانات المحلية'
    : workProgress?.stage === 'reference-index'
      ? 'إنشاء الفهرس الدلالي لأول مرة وحفظه محليًا'
      : workProgress?.stage === 'embedding'
        ? 'تحليل أسماء المهام دلاليًا'
        : 'مقارنة المهام بجميع التصنيفات المرجعية';

  const canClassify = !working &&
    !loadingReference &&
    Boolean(taxonomy?.length) &&
    modelStatus.phase === 'ready' &&
    localAiStatus.phase === 'ready';

  return (
    <div className="w-text-classifier" dir="rtl">
      <div className="w-text-reference" role="status" aria-live="polite">
        <span className={'w-text-dot' + (taxonomy ? ' ready' : '')} />
        {loadingReference
          ? referenceStatus
          : taxonomy
            ? 'ملف التصنيفات جاهز · ' + taxonomy.length.toLocaleString('ar-EG') + ' مرجع'
            : taxonomyError}
      </div>

      <div className="w-text-local-ai" role="status" aria-live="polite">
        <div className="w-text-model-line">
          <span className={'w-text-dot' + (localAiStatus.phase === 'ready' ? ' ready' : ' error')} />
          <span>{localAiStatus.message}</span>
          {localAiStatus.phase !== 'ready' && (
            <a className="w-text-setup-link" href="./Work-Helper-Ollama-Setup.ps1" download>
              تنزيل إعداد الربط المحلي
            </a>
          )}
        </div>
        {localAiStatus.phase === 'missing' && (
          <code className="w-text-local-command">ollama pull qwen3.5:9b</code>
        )}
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
      {result?.warnings?.map((warning, index) => (
        <p className="w-text-error" role="status" key={index}>تنبيه من المساعد المحلي: {warning}</p>
      ))}
      <p className="w-text-note">المراجع والفهم الدلالي ومساعد Qwen يعملون محليًا على جهازك. الصفوف الصفراء اقتراحات تحتاج مراجعة بشرية؛ أسماء المهام لا تُرسل إلى خدمة سحابية.</p>
    </div>
  );
}
