/**
 * Runs once when the Next.js server starts: background job workers (pg-boss).
 * WORKERS=off — an instance that only takes requests (jobs are still queued).
 * The import must sit inside `if (NEXT_RUNTIME === 'nodejs')`: that is how the bundler
 * drops it from the edge build (sharp, pg can't be bundled for edge).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.WORKERS === 'off') return;
    // `next build` runs this too, while collecting page data: no workers (and no database) there
    if (process.env.NEXT_PHASE === 'phase-production-build') return;
    const { startWorkers } = await import('./server/jobs/workers');
    await startWorkers().catch((e) => console.error('[workers] failed to start', e));
  }
}
