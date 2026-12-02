import { findLink, findNode, navigateToNode, nodeTitle, selectedNode } from './connections-graph.mjs';

import { inactiveMode, inactiveProjection } from './connections-inactive.mjs';

export function graphRoot(graph) {
  return graph?.rootGraph ?? graph;
}

function subgraphNodes(graph) {
  return (graph?.nodes ?? graph?._nodes ?? []).filter((node) => node.subgraph);
}

function boundaryLinks(host, input, index) {
  const graph = host.subgraph;
  const ports = (input ? graph.inputNode : graph.outputNode)?.slots;
  const port = (input && host.inputs?.[index]?._subgraphSlot) || ports?.[index];
  return port?.getLinks?.() ?? (port?.linkIds ?? []).map((id) => findLink(graph, id)).filter(Boolean);
}

function outsideLinks(host, input, index) {
  const ports = input ? host.inputs : host.outputs;
  const boundary = host.subgraph.inputNode?.slots?.[index];
  const mapped = input && boundary && ports?.find((port) => port._subgraphSlot === boundary);
  const port = mapped || ports?.[index];
  const ids = input ? [port?.link] : port?.links ?? [];
  return ids.filter((id) => id != null);
}

function walkEndpoint(location, link, upstream, projections, traversed = []) {
  const { graph, path } = location;
  const id = upstream ? link.origin_id : link.target_id;
  const index = upstream ? link.origin_slot : link.target_slot;
  if (traversed.some((step) => step.graph === graph && step.id === id && step.index === index)) return [];
  const seen = [...traversed, { graph, id, index }];
  const node = findNode(graph, id);

  if (projections && inactiveMode(node)) {
    if (!projections.has(graph)) projections.set(graph, inactiveProjection(graph));
    const { shortcuts } = projections.get(graph);
    return [...shortcuts.values()]
      .filter((shortcut) => shortcut.linkIds.some((id) => id === link.id || findLink(graph, id) === link))
      .flatMap((shortcut) => walkEndpoint(location, shortcut, upstream, projections, seen));
  }

  if (node?.subgraph) {
    const inner = { graph: node.subgraph, path: [...path, { graph, host: node }] };
    const targets = boundaryLinks(node, !upstream, index)
      .flatMap((wire) => walkEndpoint(inner, wire, upstream, projections, seen));
    if (targets.length) return targets;
  }
  if (node) return [{ ...location, id: node.id }];

  const boundary = String(id) === (upstream ? '-10' : '-20');
  const parent = path.at(-1);
  if (!boundary || !parent) return [];
  const outside = { graph: parent.graph, path: path.slice(0, -1) };
  return outsideLinks(parent.host, upstream, index)
    .map((outerId) => findLink(outside.graph, outerId))
    .filter(Boolean)
    .flatMap((wire) => walkEndpoint(outside, wire, upstream, projections, seen));
}

export function connectionTargets(location, id, upstream, skipInactive = false) {
  const link = findLink(location.graph, id);
  if (!link) return [];
  const targets = walkEndpoint(location, link, upstream, skipInactive ? new Map() : null);
  return targets.filter((target, index) => targets.findIndex((other) =>
    sameLocation(other, target),
  ) === index);
}

function sameLocation(left, right) {
  if (!left || !right || left.graph !== right.graph || left.id !== right.id) return false;
  if (!left.path || !right.path) return true;
  return left.path.length === right.path.length &&
    left.path.every((step, index) => step.host === right.path[index].host);
}

function findPaths(graph, target, visited = new Set()) {
  if (graph === target) return [[]];
  if (visited.has(graph)) return [];
  visited = new Set([...visited, graph]);
  const paths = [];
  for (const host of subgraphNodes(graph)) {
    for (const path of findPaths(host.subgraph, target, visited)) {
      paths.push([{ graph, host }, ...path]);
      if (paths.length === 2) return paths;
    }
  }
  return paths;
}

function nextFrame() {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

export function createNavigator(getCanvas, onJump) {
  const knownPaths = new WeakMap();
  let root;
  let back = [];
  let forward = [];
  let busy = false;
  let canvasElement;

  function onSubgraphOpened(event) {
    const { subgraph, closingGraph, fromNode } = event.detail;
    const callerPath = graphLocation(closingGraph).path;
    if (callerPath) knownPaths.set(subgraph, [...callerPath, { graph: closingGraph, host: fromNode }]);
  }

  function graphLocation(graph) {
    if (!graph) return { graph, path: null };
    const currentRoot = graphRoot(graph);
    let path = knownPaths.get(graph);
    if (!path || !path.every((step) => findNode(step.graph, step.host.id) === step.host)) {
      const candidates = findPaths(currentRoot, graph);
      path = candidates.length === 1 ? candidates[0] : null;
      if (path) knownPaths.set(graph, path);
    }
    return { graph, path };
  }

  function current() {
    const canvas = getCanvas();
    if (canvas?.canvas !== canvasElement) {
      canvasElement?.removeEventListener('subgraph-opened', onSubgraphOpened);
      canvasElement = canvas?.canvas;
      canvasElement?.addEventListener('subgraph-opened', onSubgraphOpened);
    }
    const graph = canvas?.graph;
    const activeRoot = graphRoot(graph);
    if (root !== activeRoot) {
      root = activeRoot;
      back = [];
      forward = [];
    }
    const id = selectedNode(canvas)?.id;
    return { ...graphLocation(graph), id };
  }

  function valid(target) {
    return target && graphRoot(target.graph) === root && findNode(target.graph, target.id) &&
      (target.path?.every(({ graph, host }) => findNode(graph, host.id) === host) ??
        target.graph === getCanvas()?.graph);
  }

  async function open(target) {
    const canvas = getCanvas();
    if (!canvas || !valid(target)) return false;
    const currentPath = graphLocation(canvas.graph).path;
    if (canvas.graph !== target.graph || !sameLocation(
      { graph: canvas.graph, id: target.id, path: currentPath }, target,
    )) {
      if (!target.path) return false;
      let shared = 0;
      while (currentPath?.[shared] && currentPath[shared].host === target.path[shared]?.host) shared++;
      const ancestor = target.path[shared]?.graph ?? target.graph;
      if (canvas.graph !== ancestor) canvas.setGraph?.(ancestor);
      if (canvas.graph !== ancestor) return false;
      for (const [index, step] of target.path.slice(shared).entries()) {
        if (typeof canvas.openSubgraph === 'function') canvas.openSubgraph(step.host.subgraph, step.host);
        else canvas.setGraph?.(step.host.subgraph);
        if (canvas.graph !== step.host.subgraph) return false;
        knownPaths.set(canvas.graph, target.path.slice(0, shared + index + 1));
      }
      knownPaths.set(target.graph, target.path);
      await nextFrame();
      await nextFrame();
    }
    if (canvas !== getCanvas() || canvas.graph !== target.graph) return false;
    canvas.ds?.stopAnimation?.();
    return navigateToNode(canvas, findNode(target.graph, target.id));
  }

  function add(stack, location) {
    if (valid(location) && !sameLocation(stack.at(-1), location)) stack.push(location);
  }

  async function move(target, from, to) {
    const origin = current();
    if (busy || !valid(target) || sameLocation(origin, target)) return false;
    busy = true;
    try {
      if (!(await open(target))) return false;
      onJump();
      if (from) from.pop();
      else forward = [];
      add(to, origin);
      return true;
    } finally {
      busy = false;
    }
  }

  function lastValid(stack, origin) {
    while (stack.length && (!valid(stack.at(-1)) || sameLocation(stack.at(-1), origin))) stack.pop();
    return stack.at(-1);
  }

  return {
    current,
    targets(location, row, upstream, skipInactive) {
      if (!location.path) {
        // A shared subgraph opened without an instance breadcrumb can still inspect direct links.
        const node = findNode(location.graph, row.endpointId);
        return node ? [{ ...location, id: node.id }] : [];
      }
      const physicalId = upstream ? row.linkIds?.[0] : row.linkIds?.at(-1);
      return connectionTargets(location, physicalId ?? row.id, upstream, skipInactive);
    },
    status(location) {
      return { back: Boolean(lastValid(back, location)), forward: Boolean(lastValid(forward, location)) };
    },
    go(target) { return move(target, null, back); },
    back() { return move(lastValid(back, current()), back, forward); },
    forward() { return move(lastValid(forward, current()), forward, back); },
  };
}

export function targetLabel(target) {
  const title = nodeTitle(findNode(target.graph, target.id));
  const path = (target.path ?? []).map((step) => nodeTitle(step.host));
  return path.length ? `${title} · ${path.join(' / ')}` : title;
}
