const sidePanels = '#first-side-panel, #last-side-panel, [data-testid="docked-agent-panel"]';

function visibleViewport(canvas) {
  const element = canvas.canvas ?? canvas.ds?.element;
  const rect = element?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return undefined;
  let left = rect.left;
  let right = rect.right;
  const center = (left + right) / 2;
  for (const panel of element.ownerDocument.querySelectorAll(sidePanels)) {
    const cover = panel.getBoundingClientRect();
    if (!cover.width || !cover.height || cover.right <= rect.left || cover.left >= rect.right ||
      cover.bottom <= rect.top || cover.top >= rect.bottom) continue;
    if ((cover.left + cover.right) / 2 < center) left = Math.max(left, cover.right);
    else right = Math.min(right, cover.left);
  }
  if (right <= left) return [0, 0, rect.width, rect.height];
  return [left - rect.left, 0, right - left, rect.height];
}

export function frameBounds(canvas, bounds) {
  if (!canvas || !bounds) return false;
  const viewport = visibleViewport(canvas);
  if (typeof canvas.animateToBounds === 'function') {
    canvas.animateToBounds(bounds, { viewport });
    return true;
  }

  const { ds } = canvas;
  if (typeof ds?.fitToBounds === 'function') {
    ds.fitToBounds(bounds, { viewport });
  } else {
    if (!ds?.offset || !viewport) return false;
    const [left, top, width, height] = viewport;
    const [x, y, boundsWidth, boundsHeight] = bounds;
    const fit = 0.8 * Math.min(width / boundsWidth, height / boundsHeight);
    const scale = Math.min(ds.max_scale ?? 4, Math.max(ds.min_scale ?? 0.05, fit));
    ds.stopAnimation?.();
    ds.scale = scale;
    ds.offset[0] = (left + width / 2) / scale - (x + boundsWidth / 2);
    ds.offset[1] = (top + height / 2) / scale - (y + boundsHeight / 2);
  }
  canvas.setDirty?.(true, true);
  return true;
}
