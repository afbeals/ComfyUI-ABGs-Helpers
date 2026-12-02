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

export function nodeConnections(graph, node) {
  function rows(slots, incoming) {
    return (slots ?? []).flatMap((slot, index) => {
      const ids = incoming ? [slot.link] : (slot.links ?? []);
      return ids.filter((id) => id != null).flatMap((id) => {
        const link = findLink(graph, id);
        if (!link) return [];
        const endpointId = incoming ? link.origin_id : link.target_id;
        const endpointIndex = incoming ? link.origin_slot : link.target_slot;
        const endpoint = findNode(graph, endpointId);
        const boundary = String(endpointId) === (incoming ? '-10' : '-20');
        const ports = boundary
          ? (incoming ? graph.inputNode : graph.outputNode)?.slots
          : (incoming ? endpoint?.outputs : endpoint?.inputs);
        const port = ports?.[endpointIndex];
        return [{
          id,
          localSlot: slotName(slot, index),
          localIndex: index,
          remoteSlot: slotName(port, endpointIndex),
          type: String(link.type ?? slot.type ?? port?.type ?? '*'),
          endpointId,
          boundary,
          title: endpoint ? nodeTitle(endpoint) : boundary ? (incoming ? 'Subgraph input' : 'Subgraph output') : 'Missing node',
        }];
      });
    });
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
