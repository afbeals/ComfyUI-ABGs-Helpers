import { findLink, findNode, nodeTitle } from './connections-graph.mjs';

const MUTED = 2;
const BYPASSED = 4;

export function inactiveMode(node) {
  if (node?.mode === MUTED) return 'Muted';
  if (node?.mode === BYPASSED) return 'Bypassed';
  return null;
}

function typesMatch(left, right) {
  if (!left || !right || left === '*' || right === '*' || left === right) return true;
  // ComfyUI uses comma-delimited union types for some slots.
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const rightTypes = right.split(',').map((type) => type.trim());
  return left.split(',').some((type) => rightTypes.includes(type.trim()));
}

function bypassInput(node, outputIndex, targetType) {
  const inputs = node.inputs ?? [];
  const output = node.outputs?.[outputIndex];
  if (!output) return undefined;
  const outputType = output.type;
  if (!targetType || targetType === '*') return inputs[outputIndex] ?? inputs[0];
  const compatible = (input) => typesMatch(input.type, outputType) && typesMatch(input.type, targetType);
  const opposite = inputs[outputIndex];
  if (opposite && compatible(opposite)) return opposite;
  return inputs.find((input) => input.type === targetType) ?? inputs.find(compatible);
}

function inputLinkIds(graph, nodes) {
  const ids = new Set();
  for (const node of nodes) {
    for (const input of node.inputs ?? []) {
      if (input.link != null) ids.add(input.link);
    }
    for (const output of node.outputs ?? []) {
      for (const id of output.links ?? []) ids.add(id);
    }
  }
  for (const slot of graph.outputNode?.slots ?? []) {
    for (const id of slot.linkIds ?? []) ids.add(id);
  }
  return ids;
}

function traceShortcut(graph, destinationId, destination, targetType) {
  const linkIds = [destinationId];
  const via = [];
  const seen = new Set(linkIds);
  let wire = destination;
  for (;;) {
    const node = findNode(graph, wire.origin_id);
    const mode = inactiveMode(node);
    if (!mode) {
      if (!node && String(wire.origin_id) !== '-10') return null;
      if (String(wire.origin_id) === String(destination.target_id)) return null;
      linkIds.reverse();
      via.reverse();
      return {
        id: `shortcut:${JSON.stringify(linkIds)}`,
        linkIds,
        via,
        muted: via.some((step) => step.mode === 'Muted'),
        origin_id: wire.origin_id,
        origin_slot: wire.origin_slot,
        target_id: destination.target_id,
        target_slot: destination.target_slot,
        type: destination.type ?? targetType,
      };
    }
    const previousId = bypassInput(node, wire.origin_slot, targetType)?.link;
    if (previousId == null || seen.has(previousId)) return null;
    const previous = findLink(graph, previousId);
    if (!previous) return null;
    seen.add(previousId);
    linkIds.push(previousId);
    via.push({ id: node.id, title: nodeTitle(node), mode });
    wire = previous;
  }
}

export function inactiveProjection(graph) {
  const hidden = new Set();
  const shortcuts = new Map();
  if (!graph) return { hidden, shortcuts };
  const nodes = graph.nodes ?? graph._nodes ?? [];
  if (!nodes.some(inactiveMode)) return { hidden, shortcuts };

  for (const id of inputLinkIds(graph, nodes)) {
    const link = findLink(graph, id);
    if (!link) continue;
    const source = findNode(graph, link.origin_id);
    const target = findNode(graph, link.target_id);
    const sourceInactive = inactiveMode(source);
    const targetInactive = inactiveMode(target);
    if (sourceInactive || targetInactive) hidden.add(id);
    if (!sourceInactive || targetInactive || (!target && String(link.target_id) !== '-20')) continue;
    const targetPort = target?.inputs?.[link.target_slot] ?? graph.outputNode?.slots?.[link.target_slot];
    const shortcut = traceShortcut(graph, id, link, targetPort?.type ?? link.type);
    if (shortcut) shortcuts.set(shortcut.id, shortcut);
  }
  return { hidden, shortcuts };
}
