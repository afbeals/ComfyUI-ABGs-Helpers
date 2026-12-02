import { findLink, findNode, selectedNode } from './connections-graph.mjs';
import { inactiveProjection } from './connections-inactive.mjs';
import { graphRoot } from './connections-navigation.mjs';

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

const colors = [
  '#51d9ff', '#ff9f75', '#be9dff', '#8ce99a', '#ffd86b',
  '#ff8fb7', '#6ee7d5', '#9fb9ff', '#ff646a', '#c7ea5b',
];

function connectionColor(index) {
  return colors[index] ?? `hsl(${((index * 137.508) % 360).toFixed(2)} 85% 67%)`;
}

function wireSignature(link) {
  return JSON.stringify([link.origin_id, link.origin_slot, link.target_id, link.target_slot]);
}

function endpointNode(graph, id) {
  return findNode(graph, id) ??
    (String(id) === '-10' ? graph.inputNode : String(id) === '-20' ? graph.outputNode : undefined);
}

function endpointBounds(node) {
  const bounds = node.boundingRect ?? node.getBounding?.();
  if (!bounds) return null;
  const rect = [bounds[0] ?? bounds.x, bounds[1] ?? bounds.y, bounds[2] ?? bounds.width, bounds[3] ?? bounds.height];
  return rect.every(Number.isFinite) && rect[2] > 0 && rect[3] > 0 ? rect : null;
}

function drawShortcut(ctx, graph, link, scale) {
  const path = fallbackPath(graph, link, []);
  if (!path) return;
  ctx.save();
  ctx.strokeStyle = link.muted ? '#eab371' : '#a2caff';
  ctx.lineWidth = 2.5 / scale;
  ctx.setLineDash([7 / scale, 4 / scale]);
  ctx.stroke(path);
  ctx.restore();
}

function drawWire(ctx, canvas, graph, link, color, scale, pixelRatio) {
  const bends = reroutes(graph, link);
  const segments = [...bends, link].map((segment) => segment.path);
  const paths = canvas.links_render_mode !== -1 && segments.every(Boolean)
    ? segments
    : [fallbackPath(graph, link, bends)].filter(Boolean);
  ctx.save();
  if (link.linkIds) ctx.setLineDash([7 / scale, 4 / scale]);
  ctx.shadowColor = color;
  ctx.shadowBlur = 10 * pixelRatio;
  ctx.strokeStyle = color;
  ctx.lineWidth = 6 / scale;
  for (const path of paths) ctx.stroke(path);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#f3fbff';
  ctx.lineWidth = 2 / scale;
  for (const path of paths) ctx.stroke(path);
  ctx.restore();
}

function drawEndpoints(ctx, endpoints, scale, pixelRatio) {
  for (const [node, rings] of endpoints) {
    const bounds = endpointBounds(node);
    if (!bounds) continue;
    const [x, y, width, height] = bounds;
    [...rings].reverse().forEach((color, i) => {
      const inset = (4 + (rings.size - i - 1) * 5) / scale;
      ctx.beginPath();
      ctx.roundRect(x - inset, y - inset, width + 2 * inset, height + 2 * inset, 7 / scale);
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 5 * pixelRatio;
      ctx.lineWidth = 4 / scale;
      ctx.stroke();
    });
  }
  ctx.shadowBlur = 0;
}

export function createLinkHighlighter(getCanvas) {
  const marksByGraph = new Map();
  let root;
  let transient;
  let overlay;
  let frame;
  let canvasElement;
  let focusCanvas;
  let restoreDrawing;
  let skipInactive = false;
  let projectionTimer;
  let projection;
  let projectedGraph;
  let projectedOnCanvas;
  let projectionCanvas;
  let restoreRenderLink;

  function suppressWire(ctx, draw) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 0, 0);
    ctx.clip();
    try {
      return draw();
    } finally {
      ctx.restore();
    }
  }

  function updateProjection(canvas, graph, force) {
    if (!force && projectedGraph === graph && projectedOnCanvas === canvas && Boolean(projection) === skipInactive) return;
    const previous = projection;
    const previousGraph = projectedGraph;
    projectedGraph = graph;
    projectedOnCanvas = canvas;
    projection = skipInactive && graph ? inactiveProjection(graph) : undefined;
    const hidden = projection?.hidden;
    const oldHidden = previous?.hidden;
    const nextCanvas = hidden?.size && typeof canvas?.renderLink === 'function' ? canvas : undefined;

    if (nextCanvas !== projectionCanvas) {
      const previousCanvas = projectionCanvas;
      restoreRenderLink?.();
      restoreRenderLink = undefined;
      projectionCanvas = nextCanvas;
      previousCanvas?.setDirty?.(true, true);
      if (nextCanvas) {
        const original = nextCanvas.renderLink;
        function renderLink(ctx, start, end, link, ...args) {
          const draw = () => original.call(this, ctx, start, end, link, ...args);
          return projectionCanvas === this && projectedGraph === this.graph && projection?.hidden.has(link?.id)
            ? suppressWire(ctx, draw)
            : draw();
        }
        nextCanvas.renderLink = renderLink;
        restoreRenderLink = () => {
          if (nextCanvas.renderLink === renderLink) nextCanvas.renderLink = original;
        };
        nextCanvas.setDirty?.(true, true);
      }
    } else if (nextCanvas && (previousGraph !== graph || oldHidden?.size !== hidden.size ||
      [...hidden].some((id) => !oldHidden?.has(id)))) {
      nextCanvas.setDirty?.(true, true);
    }
  }

  function resolvedLink(graph, id) {
    return isShortcut(id) ? projection?.shortcuts.get(id) : findLink(graph, id);
  }

  function isShortcut(id) {
    return typeof id === 'string' && id.startsWith('shortcut:');
  }

  function restoreNativeWires() {
    const previous = focusCanvas;
    restoreDrawing?.();
    restoreDrawing = undefined;
    focusCanvas = undefined;
    previous?.setDirty?.(true, true);
  }

  function applyFocus(canvas) {
    if (canvas === focusCanvas) return;
    restoreNativeWires();
    const drawConnections = canvas?.drawConnections;
    if (typeof drawConnections !== 'function') return;

    // Keep ComfyUI's native path calculation, including reroutes, while suppressing its wire painting.
    function drawHiddenConnections(ctx, ...args) {
      const marks = marksByGraph.get(this.graph);
      if (focusCanvas !== this || !marks || ![...marks.values()].some((mark) => mark.focused)) {
        return drawConnections.call(this, ctx, ...args);
      }
      return suppressWire(ctx, () => drawConnections.call(this, ctx, ...args));
    }
    focusCanvas = canvas;
    canvas.drawConnections = drawHiddenConnections;
    restoreDrawing = () => {
      if (canvas.drawConnections === drawHiddenConnections) canvas.drawConnections = drawConnections;
    };
    canvas.setDirty?.(true, true);
  }

  function current() {
    const canvas = getCanvas();
    const graph = canvas?.graph;
    if (canvas?.canvas !== canvasElement) {
      canvasElement?.removeEventListener('litegraph:set-graph', sync);
      canvasElement = canvas?.canvas;
      canvasElement?.addEventListener('litegraph:set-graph', sync);
    }
    const nextRoot = graphRoot(graph);
    if (nextRoot !== root) {
      root = nextRoot;
      marksByGraph.clear();
      transient = undefined;
    }
    if (transient && (transient.graph !== graph || transient.node !== selectedNode(canvas))) transient = undefined;
    return { canvas, graph };
  }

  function activeMarks(graph) {
    const saved = marksByGraph.get(graph);
    const result = new Map();
    for (const [id, mark] of saved ?? []) {
      if (projection?.hidden.has(id)) continue;
      const link = resolvedLink(graph, id);
      if (link && wireSignature(link) === mark.signature) result.set(id, { ...mark, link });
      else saved.delete(id);
    }
    if (saved?.size === 0) marksByGraph.delete(graph);
    if (transient && transient.graph === graph) {
      const link = resolvedLink(graph, transient.id);
      if (!link || projection?.hidden.has(transient.id) || wireSignature(link) !== transient.signature) transient = undefined;
      else if (!result.has(transient.id)) result.set(transient.id, { ...transient, link });
    }
    return result;
  }

  function sync(forceProjection = false) {
    const { canvas, graph } = current();
    updateProjection(canvas, graph, forceProjection === true);
    const marks = activeMarks(graph);
    const focused = [...marks.values()].some((mark) => mark.focused);
    applyFocus(focused ? canvas : undefined);
    const shortcuts = projection?.shortcuts;
    const needsOverlay = marks.size || (!focused && shortcuts?.size);
    if (needsOverlay && frame === undefined) frame = requestAnimationFrame(draw);
    if (!needsOverlay) {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      overlay?.remove();
      overlay = undefined;
    }
    return { canvas, graph, marks, focused, projection, skipInactive };
  }

  function draw() {
    frame = undefined;
    const { canvas, graph, marks, focused, projection } = sync();
    if (!marks.size && !projection?.shortcuts.size) return;
    const base = canvas.canvas;
    const scale = canvas.ds?.scale;
    const offset = canvas.ds?.offset;
    if (!base?.parentElement || !(scale > 0) || !offset) return;
    if (overlay?.parentElement !== base.parentElement) {
      overlay?.remove();
      overlay = document.createElement('canvas');
      overlay.className = 'abg-connections-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      base.parentElement.append(overlay);
    }
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.round(base.clientWidth * pixelRatio);
    const height = Math.round(base.clientHeight * pixelRatio);
    if (overlay.width !== width) overlay.width = width;
    if (overlay.height !== height) overlay.height = height;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    ctx.scale(pixelRatio * scale, pixelRatio * scale);
    ctx.translate(offset[0], offset[1]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (!focused) {
      for (const [id, link] of projection?.shortcuts ?? []) {
        if (!marks.has(id)) drawShortcut(ctx, graph, link, scale);
      }
    }
    const endpoints = new Map();
    for (const { link, color } of marks.values()) {
      drawWire(ctx, canvas, graph, link, color, scale, pixelRatio);
      for (const id of [link.origin_id, link.target_id]) {
        const node = endpointNode(graph, id);
        if (!node) continue;
        if (!endpoints.has(node)) endpoints.set(node, new Set());
        endpoints.get(node).add(color);
      }
    }
    drawEndpoints(ctx, endpoints, scale, pixelRatio);
  }

  function newMark(graph, link) {
    const used = new Set([...activeMarks(graph).values()].map((mark) => mark.color));
    let index = 0;
    while (used.has(connectionColor(index))) index++;
    return { color: connectionColor(index), signature: wireSignature(link) };
  }

  return {
    sync,
    toggleInactiveNodes() {
      skipInactive = !skipInactive;
      transient = undefined;
      if (skipInactive) {
        projectionTimer = setInterval(() => sync(true), 200);
      } else {
        clearInterval(projectionTimer);
        for (const [graph, marks] of marksByGraph) {
          for (const id of marks.keys()) {
            if (isShortcut(id)) marks.delete(id);
          }
          if (!marks.size) marksByGraph.delete(graph);
        }
      }
      sync(true);
    },
    toggle(graph, node, id, mode) {
      const { canvas, graph: activeGraph } = current();
      if (activeGraph !== graph || node !== selectedNode(canvas)) return;
      updateProjection(canvas, graph, false);
      const link = resolvedLink(graph, id);
      if (!link || projection?.hidden.has(id)) return;
      const active = activeMarks(graph).get(id);
      const hasTransientHighlight = transient?.id === id && transient.graph === graph;
      const style = active ? { color: active.color, signature: active.signature } : newMark(graph, link);
      if (mode === 'highlight') {
        transient = hasTransientHighlight ? undefined : { ...style, graph, node, id };
      } else {
        const marks = marksByGraph.get(graph) ?? new Map();
        const mark = marks.get(id) ?? style;
        if (hasTransientHighlight) transient = undefined;
        mark.focused = !mark.focused;
        if (mark.focused || mark.pinned) marks.set(id, mark);
        else marks.delete(id);
        if (marks.size) marksByGraph.set(graph, marks);
        else marksByGraph.delete(graph);
      }
      sync();
    },
    pinFocused() {
      const { graph, marks } = sync();
      const saved = marksByGraph.get(graph);
      const focused = [...marks.keys()].map((id) => saved?.get(id)).filter((mark) => mark?.focused);
      if (!focused.length) return;
      const pin = focused.some((mark) => !mark.pinned);
      for (const mark of focused) mark.pinned = pin;
      sync();
    },
    clearHighlight() {
      transient = undefined;
      sync();
    },
    clear() {
      marksByGraph.clear();
      transient = undefined;
      sync();
    },
    hasMarks() {
      return Boolean(transient) || marksByGraph.size > 0;
    },
  };
}
