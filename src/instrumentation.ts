export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    const { readEnv } = await import('./server/env');
    readEnv();
    const { log } = await import('./server/log');
    log('startup.config_valid');
    if (process.env.READ_ONLY_STARTUP_DIAGNOSTICS === 'true') {
      const { reportRuntimeDiagnostics } =
        await import('./server/runtime-diagnostics');
      await reportRuntimeDiagnostics();
    }
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.APP_ENV === 'production'
    ) {
      void import('./server/agent-worker')
        .then(({ startAgent }) => startAgent())
        .catch(() => console.error('AGENT_START_FAILED'));
      // Keep optional snapshot work off the readiness path.
      void import('./server/recognition-snapshot')
        .then(({ scheduleRecognitionSnapshot }) =>
          scheduleRecognitionSnapshot(),
        )
        .catch(() => {});
    }
  }
}
export async function onRequestError() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { operationalFailure } = await import('./server/operational-metrics');
    await operationalFailure('WEB_ERROR');
  }
}
