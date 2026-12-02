import { findLink, findNode, selectedNode } from './connections-graph.mjs';

function endpointPosition(graph, id, index, input) {
  const node = findNode(graph, id);
  if (node) {
    return node.getSlotPosition?.(index, input) ??
      (input ? node.getInputPos?.(index) : node.getOutputPos?.(index)) ??
      node.getConnectionPos?.(input, index);
  }
  const boundary = input ? graph.outputNode : graph.inputNode;
  return boundary?.slots?.[index]?.pos;
}

function reroutes(graph, link) {
  const result = [];
  const visited = new Set();
  let id = link.parentId;
  while (id != null && !visited.has(id)) {
    const reroute = graph.getReroute?.(id) ?? graph.reroutes?.get?.(id);
    if (!reroute) break;
    visited.add(id);
    result.unshift(reroute);
    id = reroute.parentId;
  }
  return result;
}

function fallbackPath(graph, link, bends) {
  const start = endpointPosition(graph, link.origin_id, link.origin_slot, false);
  const end = endpointPosition(graph, link.target_id, link.target_slot, true);
  if (!start || !end) return null;
  const path = new Path2D();
  path.moveTo(...start);
  let previous = start;
  for (const next of [...bends.map((reroute) => reroute.pos), end]) {
    const arc = Math.hypot(next[0] - previous[0], next[1] - previous[1]) * 0.25;
    path.bezierCurveTo(previous[0] + arc, previous[1], next[0] - arc, next[1], ...next);
    previous = next;
  }
  return path;
}

export function createLinkHighlighter(getCanvas) {
  let active;
  let overlay;
  let frame;
  let restoreDrawing;

  function change(next) {
    const previous = active?.canvas;
    restoreDrawing?.();
    restoreDrawing = undefined;
    active = next;
    if (active?.mode === 'focus') {
      const canvas = active.canvas;
      const drawConnections = canvas.drawConnections;
      if (typeof drawConnections === 'function') {
        // Let ComfyUI calculate its native paths, including reroutes, without painting other wires.
        function drawHiddenConnections(ctx, ...args) {
          if (active?.mode !== 'focus' || active.canvas !== this || active.graph !== this.graph) {
            return drawConnections.call(this, ctx, ...args);
          }
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, 0, 0);
          ctx.clip();
          try {
            return drawConnections.call(this, ctx, ...args);
          } finally {
            ctx.restore();
          }
        }
        canvas.drawConnections = drawHiddenConnections;
        restoreDrawing = () => {
          if (canvas.drawConnections === drawHiddenConnections) canvas.drawConnections = drawConnections;
        };
      }
    }
    previous?.setDirty?.(true, true);
    if (active?.canvas !== previous) active?.canvas.setDirty?.(true, true);
    if (!active) {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      overlay?.remove();
      overlay = undefined;
    } else if (frame === undefined) {
      frame = requestAnimationFrame(draw);
    }
  }

  function draw() {
    frame = undefined;
    if (!active) return;
    const { canvas, graph, node, id } = active;
    const link = findLink(graph, id);
    if (canvas !== getCanvas() || graph !== canvas.graph || node !== selectedNode(canvas) || !link) {
      change(undefined);
      return;
    }
    const base = canvas.canvas;
    const scale = canvas.ds?.scale;
    const offset = canvas.ds?.offset;
    if (base?.parentElement && scale > 0 && offset) {
      if (!overlay?.isConnected) {
        overlay = document.createElement('canvas');
        overlay.className = 'abg-connections-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        base.parentElement.append(overlay);
      }
      const width = base.clientWidth;
      const height = base.clientHeight;
      const pixelRatio = window.devicePixelRatio || 1;
      if (overlay.width !== Math.round(width * pixelRatio)) overlay.width = Math.round(width * pixelRatio);
      if (overlay.height !== Math.round(height * pixelRatio)) overlay.height = Math.round(height * pixelRatio);
      const ctx = overlay.getContext('2d');
      ctx.resetTransform();
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      ctx.scale(pixelRatio * scale, pixelRatio * scale);
      ctx.translate(offset[0], offset[1]);

      const bends = reroutes(graph, link);
      const segments = [...bends, link].map((segment) => segment.path);
      const paths = canvas.links_render_mode !== -1 && segments.every(Boolean)
        ? segments
        : [fallbackPath(graph, link, bends)].filter(Boolean);
      const inverseScale = 1 / scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = '#48d5ff';
      ctx.shadowBlur = 10 * pixelRatio;
      ctx.strokeStyle = '#51d9ff';
      ctx.lineWidth = 6 * inverseScale;
      for (const path of paths) ctx.stroke(path);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#e8faff';
      ctx.lineWidth = 2.5 * inverseScale;
      for (const path of paths) ctx.stroke(path);
    }
    frame = requestAnimationFrame(draw);
  }

  return {
    get active() { return active; },
    click(graph, node, id, focus) {
      const canvas = getCanvas();
      if (canvas?.graph !== graph || node !== selectedNode(canvas)) return;
      const same = active?.graph === graph && active?.id === id;
      if (!focus && same) return;
      const mode = focus && !(same && active.mode === 'focus') ? 'focus' : 'highlight';
      change({ canvas, graph, node, id, mode });
    },
    clear() { if (active) change(undefined); },
  };
}
