import { db } from './db';
import { runWorker } from './worker';

let running: Promise<unknown> | null = null;
let again = false;

/**
 * Start delivering right after an event arrives, without one worker per request. The database
 * timer is the safety net if this instance is stopped before finishing.
 */
export function kick(): Promise<unknown> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runWorker(db());
    } while (again);
  })().finally(() => { running = null; });
  return running;
}
