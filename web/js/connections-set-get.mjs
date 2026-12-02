import { findNode, nodeTitle } from './connections-graph.mjs';

function graphNodes(graph) {
  return graph?.nodes ?? graph?._nodes ?? [];
}

function nodeRole(node) {
  if (node?.type === 'GetNode' && typeof node.findSetter === 'function') return 'Get';
  if (node?.type === 'SetNode' && typeof node.findGetters === 'function') return 'Set';
  return null;
}

function channelName(node) {
  const value = node.widgets?.[0]?.value;
  return typeof value === 'string' ? value : '';
}

function ancestors(location) {
  const steps = location.path ?? [];
  const result = [location];
  for (let i = steps.length - 1; i >= 0; i--) {
    result.push({ graph: steps[i].graph, path: steps.slice(0, i) });
  }
  return result;
}

function resolveSetter(getter, location, channel) {
  // KJNodes resolves the name itself. Its virtual-output method can show alerts
  // and returns the upstream producer, so use the Set node lookup instead.
  const setter = getter.findSetter(location.graph);
  if (!setter) return { status: 'missing' };

  const scope = ancestors(location);
  const target = scope.find(({ graph }) => findNode(graph, setter.id) === setter);
  if (!target || nodeRole(setter) !== 'Set') return { status: 'scope' };

  // KJNodes rejects cross-graph reads when more than one matching Set is in scope.
  if (target.graph !== location.graph) {
    const matches = scope.reduce((count, entry) => count +
      graphNodes(entry.graph).filter((node) => nodeRole(node) === 'Set' && channelName(node) === channel).length, 0);
    if (matches > 1) return { status: 'ambiguous' };
  }
  return { target: { graph: target.graph, path: target.path, id: setter.id }, setter };
}

function* descendants(location, seen = new Set()) {
  if (seen.has(location.graph)) return;
  yield location;
  if (!location.path) return;
  const visited = new Set([...seen, location.graph]);
  for (const host of graphNodes(location.graph)) {
    if (host.subgraph) {
      yield* descendants({
        graph: host.subgraph,
        path: [...location.path, { graph: location.graph, host }],
      }, visited);
    }
  }
}

function pairingRow(target, node, channel) {
  const hosts = target.path?.map(({ host }) => host);
  const path = hosts?.map(nodeTitle).join(' / ');
  return {
    id: JSON.stringify([channel, hosts?.map((host) => host.id), node.id]),
    title: nodeTitle(node),
    description: `Node #${node.id}${path ? ` · ${path}` : ''}`,
    targets: [target],
  };
}

export function setGetPairings(location, node) {
  const role = nodeRole(node);
  if (!role || !location.graph) return null;
  const channel = channelName(node);
  if (!channel) return { channel, rows: [], message: 'No channel selected.' };

  if (role === 'Get') {
    const result = resolveSetter(node, location, channel);
    const messages = {
      missing: 'No matching Set in scope.',
      scope: 'Open this subgraph from its parent to resolve the Set.',
      ambiguous: 'Multiple matching Sets are in scope.',
    };
    return result.target
      ? { channel, rows: [pairingRow(result.target, result.setter, channel)] }
      : { channel, rows: [], message: messages[result.status] };
  }

  const rows = [];
  for (const target of descendants(location)) {
    for (const getter of graphNodes(target.graph)) {
      if (nodeRole(getter) !== 'Get' || channelName(getter) !== channel) continue;
      const result = resolveSetter(getter, target, channel);
      if (result.setter === node) rows.push(pairingRow({ ...target, id: getter.id }, getter, channel));
    }
  }
  return { channel, rows, message: rows.length ? undefined : 'No Get nodes read this Set.' };
}

export function visiblePairingEndpoint(location, target) {
  if (location.graph === target.graph &&
    location.path?.every((step, index) => step.host === target.path?.[index]?.host) !== false &&
    location.path?.length === target.path?.length) {
    return findNode(location.graph, target.id);
  }
  if (!location.path || !target.path) return null;
  const next = target.path[location.path.length];
  if (next?.graph !== location.graph || !location.path.every((step, index) => step.host === target.path[index]?.host)) return null;
  return next.host;
}
