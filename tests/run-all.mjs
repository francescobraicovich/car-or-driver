// Runs the tests several at a time, each in its own process, and prints the output of each when it ends. After a failure no other test starts.
import { execFile } from 'node:child_process';
import { availableParallelism, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The longest first, so that the others fill the time beside them. The tests of an inner list run one after another.
const TESTS = [
  'golden.mjs',
  'test-state-space.mjs',
  'test-state-space-forecast.mjs',
  'test-continuous-form.mjs',
  'test-model-file.mjs',
  'test-question-pool.mjs',
  ['test-compliance.mjs', 'test-search-engine-pages.mjs'], // both build the site into dist/ and remove it
  'test-graph-production.mjs',
  'test-eval.mjs',
  'test-head-to-head-breakdown.mjs',
  'test-form-shift.mjs',
  'test-scenario.mjs',
  'test-fast-paths.mjs',
  'test-qualifying-outliers.mjs',
  'test-short-race.mjs',
  'test-lap-overlap.mjs',
  'test-weekend-integrity.mjs',
  'test-historical-entries.mjs',
  'test-evidence-integrity.mjs',
  'test-backtest-integrity.mjs',
  'test-charts.mjs',
  'test-rating-reference.mjs',
  'test-chart-math.mjs',
  'test-dom-ids.mjs',
  'test-form-state.mjs',
  'test-current-form-candidates.mjs',
  'test-scenario-effects.mjs',
  'test-hybrid.mjs',
  'test-rating-principles.mjs',
  'test-teammate-graph-core.mjs',
  'test-teammate-graph-exam.mjs',
  'test-graph-evidence.mjs',
  'test-unified-ratings.mjs',
  'test-unified-production.mjs',
  'test-retrospective-projection.mjs',
  'test-retrospective-publication.mjs',
  'test-unified-grid.mjs',
  'test-graph-rating-principles.mjs',
  'test-chronological-validation.mjs',
  'test-evaluation-diagnostics.mjs',
  'test-graph-car-research.mjs',
  'test-stable-rating-metrics.mjs',
  'test-frozen-mover-predictions.mjs',
  'test-transfer-learning-rules.mjs',
  'test-temporal-teammate-graph.mjs',
  'test-temporal-rating-principles.mjs',
  'test-stable-simulation.mjs',
  'test-rane-benchmark.mjs',
  'test-literature-benchmark.mjs',
  'test-synthetic-v2.mjs',
  'test-data-manifest.mjs',
  'test-gp-refresh.mjs',
  'test-gp-build.mjs',
  'test-rating-file-packing.mjs',
  'test-methodology-example.mjs',
  'test-race-laps.mjs',
  'test-stage.mjs',
  'test-stage-models.mjs',
  'test-stage-model-motion.mjs',
  'test-insights.mjs',
  'test-prediction.mjs',
  'test-layering.mjs',
  'test-teammate-graph.mjs',
  'test-site-imports.mjs',
  'test-repository-structure.mjs',
  'test-build-pages.mjs',
  '../research/unified-ratings/test_model.py',
  '../research/newcomer-priors/test_priors.py',
  '../research/unified-form/test_form.py',
  '../research/unified-form/test_heads.py',
  '../research/unified-form/test_grid.py',
];

function run(test) {
  const program = test.endsWith('.py') ? 'python3' : process.execPath;
  const env = { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' };
  return new Promise((resolve) => {
    execFile(program, [`tests/${test}`], { cwd: ROOT, env, maxBuffer: Infinity }, (error, output, errors) => {
      console.log(`\n# ${test}\n${output}${errors}`.trimEnd());
      if (error) console.error(`FAILED: ${test} (${error.signal ?? error.code})`);
      resolve(!error);
    });
  });
}

// A test that builds the model needs more than 1 GB, and a deployment builder has less memory than its processors could fill.
const memory = Math.min(totalmem(), process.constrainedMemory() || Infinity);
const simultaneous = Math.max(1, Math.min(availableParallelism(), Math.floor(memory / (1.5 * 1024 ** 3))));
const waiting = [...TESTS];
const failed = [];
async function work() {
  while (waiting.length && !failed.length) for (const test of [waiting.shift()].flat()) if (!(await run(test))) failed.push(test);
}
await Promise.all(Array.from({ length: simultaneous }, work));
if (failed.length) {
  console.error(`\nFAILED: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('\nAll tests passed.');
