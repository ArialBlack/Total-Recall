import 'server-only';
import { QUEUE, getBoss, type ProcessJob } from '../queue';
import { processMemory } from './process-memory';
import { aiMemory } from './ai-memory';

/** Starts the job workers of this process (called from instrumentation.ts) */
export async function startWorkers() {
  const boss = await getBoss();
  await boss.work<ProcessJob>(QUEUE.process, { localConcurrency: 2, pollingIntervalSeconds: 1 }, async ([job]) => {
    await processMemory(job.data.memoryId, job.retryCount);
  });
  await boss.work<ProcessJob>(QUEUE.ai, { localConcurrency: 2, pollingIntervalSeconds: 1 }, async ([job]) => {
    await aiMemory(job.data.memoryId, job.retryCount);
  });
  console.log('[workers] memory processing and AI started');
}
