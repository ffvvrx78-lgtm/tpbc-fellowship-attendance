import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'tpbc-fellowship-attendance',
    entrypoint,
    compatibilityDate: '2026-12-30',
    compatibilityFlags: ['nodejs_compat'],
    placement: { mode: 'smart' },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/prayer', '/prayer/*', '/Prayer', '/Prayer/*', '/PRAYER', '/PRAYER/*'],
    },
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true },
    },
    env: {
      DB: bindings.d1({
        id: '0a558294-326c-4a50-b469-d630f84809ae',
        name: 'tpbc-fellowship-attendance-db',
      }),
      ASSETS: bindings.assets(),
    },
  },
});
