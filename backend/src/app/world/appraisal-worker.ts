import { parentPort } from 'node:worker_threads';
import { open, shortlists } from './appraisal.ts';

parentPort!.on('message', ({ shared, buyers, keep }: { shared: SharedArrayBuffer; buyers: string[]; keep: number }) => parentPort!.postMessage(shortlists(open(shared), buyers, keep)));
