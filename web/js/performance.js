import { app } from '../../../scripts/app.js';
import { performanceSetting, setPerformanceEnabled } from './performance-state.mjs';

const trials = [
  ['Hide wires', 'Comfy.LinkRenderMode', -1, (value) => Number.isFinite(value)],
  ['Reduce animations', 'Comfy.Appearance.DisableAnimations', true, (value) => typeof value === 'boolean'],
  ['Disable live previews', 'Comfy.Execution.PreviewMethod', 'none', (value) => typeof value === 'string'],
];

const trialStorageKey = 'ABG.Helpers.Performance.Trial';
let enabled = false;
let dialog;
let sample;
let trial;
let changingTrial = false;

function settings() {
  return app.extensionManager?.setting;
}

function saveTrial(value) {
  try {
    if (value) sessionStorage.setItem(trialStorageKey, JSON.stringify(value));
    else sessionStorage.removeItem(trialStorageKey);
  } catch {
    // The timed restoration still works when session storage is unavailable.
  }
}

async function restoreInterruptedTrial() {
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(trialStorageKey));
  } catch {
    return;
  }
  if (!saved) return;
  const definition = trials.find(([, key, value]) => key === saved.key && Object.is(value, saved.applied));
  const manager = settings();
  if (!definition || !definition[3](saved.previous) || !Object.is(manager?.get?.(saved.key), saved.applied)) {
    saveTrial(null);
    return;
  }
  trial = { ...saved, label: definition[0] };
  await endTrial();
}

function showStatus(message) {
  const status = dialog?.querySelector('[role="status"]');
  if (status) status.textContent = message;
}

function updateControls() {
  const manager = settings();
  for (const [index, [, key, applied, supported]] of trials.entries()) {
    const button = dialog?.querySelector(`[data-trial="${index}"]`);
    if (!button) continue;
    const current = manager?.get?.(key);
    button.disabled = changingTrial || Boolean(trial) || typeof manager?.set !== 'function' ||
      !supported(current) || Object.is(current, applied);
  }
  const stop = dialog?.querySelector('[data-stop-trial]');
  if (stop) stop.disabled = changingTrial || !trial;
}

async function endTrial(message) {
  if (!trial || changingTrial) return;
  changingTrial = true;
  updateControls();
  const { label, key, applied, previous, timeout } = trial;
  clearTimeout(timeout);
  try {
    const manager = settings();
    if (Object.is(manager?.get?.(key), applied)) await manager.set(key, previous);
    trial = undefined;
    saveTrial(null);
    showStatus(message ?? `${label} trial ended.`);
  } catch (error) {
    showStatus(`Could not restore ${label}: ${error.message}. Try ending the trial again.`);
  } finally {
    changingTrial = false;
    updateControls();
  }
}

async function startTrial(index) {
  if (!enabled || changingTrial || trial) return;
  const [label, key, applied, supported] = trials[index];
  const manager = settings();
  const previous = manager?.get?.(key);
  if (!supported(previous) || Object.is(previous, applied) || typeof manager?.set !== 'function') return;
  changingTrial = true;
  updateControls();
  try {
    saveTrial({ key, applied, previous });
    await manager.set(key, applied);
    trial = { label, key, applied, previous, timeout: setTimeout(() => void endTrial(), 30000) };
    showStatus(`${label} trial active for 30 seconds.`);
  } catch (error) {
    if (Object.is(manager.get(key), applied)) trial = { label, key, applied, previous };
    else saveTrial(null);
    showStatus(`Could not start ${label}: ${error.message}`);
  } finally {
    changingTrial = false;
    if (trial && (!enabled || !dialog?.open)) void endTrial();
    updateControls();
  }
}

function stopSample(message = '') {
  if (!sample) return;
  sample.observer?.disconnect();
  cancelAnimationFrame(sample.frame);
  clearTimeout(sample.timeout);
  document.removeEventListener('visibilitychange', handleVisibility);
  sample = undefined;
  if (dialog) dialog.querySelector('[data-measure]').disabled = false;
  showStatus(message);
}

function handleVisibility() {
  if (document.hidden) stopSample('Measurement stopped because the tab was hidden.');
}

function measure() {
  if (!enabled || !dialog?.open || sample || document.hidden) return;
  const gaps = [];
  const started = performance.now();
  const state = { gaps, previous: started, blocking: 0, longFrames: 0 };
  sample = state;
  const report = dialog.querySelector('textarea');
  report.value = '';
  dialog.querySelector('[data-copy]').disabled = true;
  dialog.querySelector('[data-measure]').disabled = true;
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('long-animation-frame')) {
    state.observer = new PerformanceObserver((list) => accumulate(list.getEntries()));
    state.observer.observe({ type: 'long-animation-frame' });
  }
  function accumulate(entries) {
    for (const entry of entries) {
      if (entry.startTime < started) continue;
      state.longFrames += 1;
      state.blocking += entry.blockingDuration;
    }
  }
  function tick(timestamp) {
    if (timestamp >= state.previous) gaps.push(timestamp - state.previous);
    state.previous = timestamp;
    state.frame = requestAnimationFrame(tick);
  }
  state.frame = requestAnimationFrame(tick);
  state.timeout = setTimeout(() => {
    if (state.observer) accumulate(state.observer.takeRecords());
    gaps.sort((a, b) => a - b);
    const p95 = gaps[Math.ceil(gaps.length * .95) - 1];
    const graph = app.canvas?.graph;
    const nodes = graph?.nodes ?? graph?._nodes;
    report.value = [
      'ABGs Helpers · 20-second UI measurement',
      `Current graph nodes: ${nodes?.length ?? 'Unavailable'}`,
      `Frame gap p95: ${p95 === undefined ? 'Unavailable' : `${p95.toFixed(1)} ms`}`,
      `Frame gaps over 50 ms: ${gaps.filter((gap) => gap > 50).length}`,
      `Long animation frames: ${state.observer ? state.longFrames : 'Unavailable'}`,
      `Long animation frame blocking time: ${state.observer ? `${state.blocking.toFixed(1)} ms` : 'Unavailable'}`,
    ].join('\n');
    dialog.querySelector('[data-copy]').disabled = false;
    stopSample('Measurement complete.');
  }, 20000);
  document.addEventListener('visibilitychange', handleVisibility);
  showStatus('Measuring for 20 seconds. Use the canvas as usual.');
}

function openTools() {
  if (!enabled) {
    app.extensionManager?.toast?.info?.({ summary: 'Enable performance tools in ABGs Helpers settings.' });
    return;
  }
  if (dialog?.open) {
    dialog.focus();
    return;
  }
  const tools = document.createElement('dialog');
  tools.className = 'abg-performance';
  tools.setAttribute('aria-labelledby', 'abg-performance-title');
  tools.innerHTML = `
    <header><h2 id="abg-performance-title">ABGs Helpers Performance</h2><button type="button" data-close>Close</button></header>
    <section><h3>Responsiveness</h3>
    <button type="button" data-measure>Measure for 20 seconds</button>
    <button type="button" data-copy disabled>Copy report</button>
    <textarea aria-label="Responsiveness report" readonly rows="6"></textarea></section>
    <section><h3>Setting trials</h3><p>Try one setting for 30 seconds.</p>
    <div>${trials.map(([label], index) => `<button type="button" data-trial="${index}">${label}</button>`).join(' ')}
    <button type="button" data-stop-trial disabled>End trial</button></div></section>
    <p role="status"></p>`;
  if (!document.querySelector('link[data-abg-performance]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('../css/performance.css', import.meta.url).href;
    link.dataset.abgPerformance = '';
    document.head.append(link);
  }
  document.body.append(tools);
  dialog = tools;
  tools.querySelector('[data-close]').onclick = () => tools.close();
  tools.querySelector('[data-measure]').onclick = measure;
  tools.querySelector('[data-copy]').onclick = async () => {
    const report = tools.querySelector('textarea');
    try {
      await navigator.clipboard.writeText(report.value);
      showStatus('Report copied.');
    } catch {
      report.select();
      showStatus('Report selected. Use your keyboard shortcut to copy it.');
    }
  };
  tools.querySelectorAll('[data-trial]').forEach((button) => {
    button.onclick = () => void startTrial(Number(button.dataset.trial));
  });
  tools.querySelector('[data-stop-trial]').onclick = () => void endTrial();
  tools.addEventListener('close', () => {
    stopSample();
    void endTrial();
    tools.remove();
    if (dialog === tools) dialog = undefined;
  }, { once: true });
  tools.show();
  updateControls();
}

function toggle(value) {
  enabled = value === true;
  setPerformanceEnabled(enabled);
  if (!enabled) {
    stopSample();
    void endTrial();
    dialog?.close();
  }
}

app.registerExtension({
  name: 'ABG.Helpers.Performance',
  settings: [{
    id: performanceSetting,
    name: 'Enable performance tools',
    category: ['ABGs Helpers', 'Performance', 'Enable performance tools'],
    type: 'boolean',
    defaultValue: false,
    onChange: toggle,
  }],
  commands: [{ id: 'ABG.Helpers.Performance.Measure', label: 'Measure UI responsiveness', function: openTools }],
  menuCommands: [{ path: ['extensions'], commands: ['ABG.Helpers.Performance.Measure'] }],
  setup() {
    toggle(settings()?.get?.(performanceSetting));
    return restoreInterruptedTrial();
  },
});
