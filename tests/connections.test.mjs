import assert from 'node:assert/strict';
import test from 'node:test';

import { navigateToNode, nodeConnections, selectedNode } from '../web/js/connections-graph.mjs';

const loader = { id: 1, title: 'Image Loader', outputs: [{ name: 'IMAGE' }] };
const resize = {
  id: '2',
  title: 'Resize',
  inputs: [{ name: 'image', link: 0 }, { name: 'unused', link: null }],
  outputs: [{ name: 'resized', links: [6, 7, 8] }],
};
const save = { id: 3, title: 'Save Image', inputs: [{ name: 'images' }] };
const preview = { id: 4, title: 'Preview Image', inputs: [{ name: 'images' }] };
const nodes = new Map([loader, resize, save, preview].map((node) => [node.id, node]));
const links = new Map([
  [0, { origin_id: 1, origin_slot: 0, target_id: '2', target_slot: 0, type: 'IMAGE' }],
  [6, { origin_id: '2', origin_slot: 0, target_id: 3, target_slot: 0, type: 'IMAGE' }],
  [7, { origin_id: '2', origin_slot: 0, target_id: 4, target_slot: 0, type: 'IMAGE' }],
  [8, { origin_id: '2', origin_slot: 0, target_id: -20, target_slot: 0, type: 'IMAGE' }],
]);
const modern = { getNodeById: (id) => nodes.get(id), getLink: (id) => links.get(id) };
const legacy = { getNodeById: modern.getNodeById, links: Object.fromEntries(links) };

for (const [name, graph] of [['modern', modern], ['legacy', legacy]]) {
  test(`lists input, output fan-out, and subgraph boundary links with the ${name} graph API`, () => {
    const { inputs, outputs } = nodeConnections(graph, resize);
    assert.deepEqual(inputs, [{
      id: 0, localSlot: 'image', remoteSlot: 'IMAGE', type: 'IMAGE',
      endpointId: 1, title: 'Image Loader', canNavigate: true,
    }]);
    assert.deepEqual(outputs.map(({ id, endpointId, title, canNavigate }) => [id, endpointId, title, canNavigate]), [
      [6, 3, 'Save Image', true], [7, 4, 'Preview Image', true], [8, -20, 'Subgraph output', false],
    ]);
  });
}

test('reads both selection APIs and ignores stale or multiple nodes', () => {
  assert.equal(selectedNode({ graph: modern, selectedItems: new Set([resize]) }), resize);
  assert.equal(selectedNode({ graph: legacy, selected_nodes: { 2: resize } }), resize);
  assert.equal(selectedNode({ graph: modern, selectedItems: new Set([{ ...resize }]) }), null);
  assert.equal(selectedNode({ graph: modern, selectedItems: new Set([resize, save]) }), null);
});

test('selects and centers nodes through the modern and legacy canvas APIs', () => {
  for (const method of ['selectItems', 'selectNode']) {
    const calls = [];
    const canvas = {
      [method]: (argument) => calls.push(['select', method === 'selectItems' ? argument[0] : argument]),
      centerOnNode: (node) => calls.push(['center', node]),
    };
    assert.equal(navigateToNode(canvas, save), true);
    assert.deepEqual(calls, [['select', save], ['center', save]]);
  }
});
