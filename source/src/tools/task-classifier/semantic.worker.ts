import {
  classifyTasksSemantically,
  prepareSemanticModel,
  subscribeSemanticModelProgress,
} from './semantic';
import type { TaxonomyRecord } from './classify';
import { checkLocalReasoningModel } from './ollama';

type WorkerRequest =
  | { type: 'prepare' }
  | { type: 'classify'; taskNames: string[]; taxonomy: TaxonomyRecord[] };

type WorkerResponse =
  | { type: 'progress'; progress: import('./semantic').SemanticModelProgress }
  | { type: 'ready' }
  | { type: 'local-ai-status'; status: import('./ollama').LocalAiConnectionStatus }
  | { type: 'result'; result: import('./classify').ClassificationResult }
  | { type: 'work-progress'; progress: import('./semantic').ClassificationWorkProgress }
  | { type: 'error'; message: string };

const workerScope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void) => void;
  postMessage: (message: WorkerResponse) => void;
};

subscribeSemanticModelProgress((progress) => {
  workerScope.postMessage({ type: 'progress', progress });
});

workerScope.addEventListener('message', async (event) => {
  const request = event.data;
  try {
    if (request.type === 'prepare') {
      await prepareSemanticModel();
      const localAiStatus = await checkLocalReasoningModel();
      workerScope.postMessage({ type: 'local-ai-status', status: localAiStatus });
      workerScope.postMessage({ type: 'ready' });
      return;
    }

    if (request.type === 'classify') {
      const result = await classifyTasksSemantically(request.taskNames, request.taxonomy, (progress) => {
        workerScope.postMessage({ type: 'work-progress', progress });
      });
      workerScope.postMessage({ type: 'result', result });
    }
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
