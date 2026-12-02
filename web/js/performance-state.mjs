export const performanceSetting = 'ABG.Helpers.Performance.Enabled';
let enabled = false;

export function setPerformanceEnabled(value) {
  enabled = value === true;
}

export function coalesceRefresh(refresh) {
  let frame;
  function cancel() {
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    frame = undefined;
  }
  function request() {
    if (!enabled) {
      cancel();
      refresh();
    } else if (frame === undefined) {
      frame = requestAnimationFrame(() => {
        frame = undefined;
        refresh();
      });
    }
  }
  request.cancel = cancel;
  return request;
}
