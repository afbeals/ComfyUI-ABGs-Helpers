export function selectedNode(canvas) {
  const graph = canvas?.graph;
  if (!graph) return null;
  const selected = canvas.selectedItems ?? Object.values(canvas.selected_nodes ?? {});
  const [item, ...others] = selected;
  return others.length === 0 && item?.id != null && graph.getNodeById(item.id) === item ? item : null;
}

export function findNode(graph, id) {
  return graph?.getNodeById(id) ?? null;
}

export function findLink(graph, id) {
  return graph.getLink?.(id) ?? graph.links?.get?.(id) ?? graph.links?.[id];
}

export function nodeTitle(node) {
  return node.title || node.type || 'Untitled node';
}

function slotName(slot, index) {
  return slot?.label || slot?.name || `Slot ${index + 1}`;
}

function connectionRow(graph, node, link, id, incoming) {
  const localIndex = incoming ? link.target_slot : link.origin_slot;
  const endpointId = incoming ? link.origin_id : link.target_id;
  const endpointIndex = incoming ? link.origin_slot : link.target_slot;
  const endpoint = findNode(graph, endpointId);
  const boundary = String(endpointId) === (incoming ? '-10' : '-20');
  const ports = boundary
    ? (incoming ? graph.inputNode : graph.outputNode)?.slots
    : (incoming ? endpoint?.outputs : endpoint?.inputs);
  const port = ports?.[endpointIndex];
  const slot = (incoming ? node.inputs : node.outputs)?.[localIndex];
  const row = {
    id,
    localSlot: slotName(slot, localIndex),
    localIndex,
    remoteSlot: slotName(port, endpointIndex),
    type: String(link.type ?? slot?.type ?? port?.type ?? '*'),
    endpointId,
    boundary,
    title: endpoint ? nodeTitle(endpoint) : boundary ? (incoming ? 'Subgraph input' : 'Subgraph output') : 'Missing node',
  };
  if (link.linkIds) {
    row.linkIds = link.linkIds;
    row.via = link.via;
    row.muted = link.muted;
  }
  return row;
}

export function nodeConnections(graph, node, projection) {
  function rows(slots, incoming) {
    const direct = (slots ?? []).flatMap((slot) => {
      const ids = incoming ? [slot.link] : (slot.links ?? []);
      return ids.filter((id) => id != null && !projection?.hidden.has(id)).flatMap((id) => {
        const link = findLink(graph, id);
        return link ? [connectionRow(graph, node, link, id, incoming)] : [];
      });
    });
    if (!projection?.shortcuts.size) return direct;
    const shortcuts = [];
    for (const [id, link] of projection.shortcuts) {
      if (String(incoming ? link.target_id : link.origin_id) === String(node.id)) {
        shortcuts.push(connectionRow(graph, node, link, id, incoming));
      }
    }
    return [...direct, ...shortcuts].sort((a, b) => a.localIndex - b.localIndex);
  }

  return {
    inputs: rows(node.inputs, true),
    outputs: rows(node.outputs, false),
  };
}

export function navigateToNode(canvas, node) {
  if (!canvas || !node || typeof canvas.centerOnNode !== 'function') return false;
  if (typeof canvas.selectItems === 'function') canvas.selectItems([node]);
  else canvas.selectNode?.(node);
  canvas.centerOnNode(node);
  return true;
}
