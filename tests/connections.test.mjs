import assert from 'node:assert/strict';
import test from 'node:test';

import { navigateToNode, nodeConnections, selectedNode } from '../web/js/connections-graph.mjs';

import { createLinkHighlighter } from '../web/js/connections-highlight.mjs';
import { connectionTargets, createNavigator } from '../web/js/connections-navigation.mjs';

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
      id: 0, localSlot: 'image', localIndex: 0, remoteSlot: 'IMAGE', type: 'IMAGE',
      endpointId: 1, title: 'Image Loader', boundary: false,
    }]);
    assert.deepEqual(outputs.map(({ id, endpointId, title, boundary }) => [id, endpointId, title, boundary]), [
      [6, 3, 'Save Image', false], [7, 4, 'Preview Image', false], [8, -20, 'Subgraph output', true],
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

function graphFixture() {
  function graph(nodes, links, extra) {
    return {
      nodes,
      getNodeById: (id) => nodes.find((node) => node.id === id),
      getLink: (id) => links[id],
      ...extra,
    };
  }

  const wire = (origin_id, target_id) => ({ origin_id, target_id, origin_slot: 0, target_slot: 0 });
  const source = { id: 11, outputs: [{ links: [1] }] };
  const sink = { id: 12, inputs: [{ link: 2 }] };
  const helper = { id: 21, inputs: [{ link: 3 }], outputs: [{ links: [5] }] };
  const preview = { id: 22, inputs: [{ link: 4 }] };
  const host = { id: 13, inputs: [{ link: 1 }], outputs: [{ links: [2] }] };
  const root = graph([source, sink, host], { 1: wire(11, 13), 2: wire(13, 12) });
  const child = graph([helper, preview], { 3: wire(-10, 21), 4: wire(-10, 22), 5: wire(21, -20) }, {
    rootGraph: root,
    inputNode: { slots: [{ linkIds: [3, 4] }] },
    outputNode: { slots: [{ linkIds: [5] }] },
  });
  host.subgraph = child;
  return { root, child, host, source, helper };
}

test('follows fan-out into a subgraph and boundary links back to the parent', () => {
  const { root, child, host } = graphFixture();
  const innerPath = [{ graph: root, host }];
  assert.deepEqual(connectionTargets({ graph: root, path: [] }, 1, false).map((target) => target.id), [21, 22]);
  assert.deepEqual(connectionTargets({ graph: root, path: [] }, 2, true), [{ graph: child, path: innerPath, id: 21 }]);
  assert.deepEqual(connectionTargets({ graph: child, path: innerPath }, 3, true), [{ graph: root, path: [], id: 11 }]);
  assert.deepEqual(connectionTargets({ graph: child, path: innerPath }, 5, false), [{ graph: root, path: [], id: 12 }]);
});

test('history retraces cross-graph jumps and opens the subgraph through its host', async (t) => {
  const { root, child, host, source, helper } = graphFixture();
  t.mock.method(globalThis, 'setTimeout', (callback) => queueMicrotask(callback));
  const originalFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = queueMicrotask;
  t.after(() => {
    if (originalFrame) globalThis.requestAnimationFrame = originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  const entries = [];
  const canvas = {
    graph: root,
    selectedItems: new Set([source]),
    centerOnNode: (node) => entries.push(node.id),
    selectItems(items) { this.selectedItems = new Set(items); },
    setGraph(graph) { this.graph = graph; },
    openSubgraph(graph, instance) {
      assert.equal(instance, host);
      this.setGraph(graph);
    },
  };
  const nav = createNavigator(() => canvas, () => {});
  nav.current();
  assert.equal(await nav.go({ graph: child, path: [{ graph: root, host }], id: helper.id }), true);
  assert.equal(canvas.graph, child);
  assert.deepEqual(nav.status(nav.current()), { back: true, forward: false });
  assert.equal(await nav.back(), true);
  assert.equal(canvas.graph, root);
  assert.equal(await nav.forward(), true);
  assert.deepEqual(entries, [21, 11, 21]);
});

test('assigns unique colors to ten focused wires and generates colors for additional wires', (t) => {
  const originalFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  t.after(() => {
    if (originalFrame) globalThis.requestAnimationFrame = originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  const node = { id: 1 };
  const links = Array.from({ length: 12 }, (_, index) => ({
    origin_id: node.id, origin_slot: 0, target_id: index + 2, target_slot: 0,
  }));
  const graph = { getNodeById: (id) => id === node.id ? node : null, getLink: (id) => links[id] };
  const canvas = { graph, selectedItems: new Set([node]) };
  const highlighter = createLinkHighlighter(() => canvas);
  links.forEach((_, index) => highlighter.toggle(graph, node, index, 'focused'));
  const colors = [...highlighter.sync().marks.values()].map((mark) => mark.color);
  assert.equal(colors.length, 12);
  assert.equal(new Set(colors).size, 12);
  assert.ok(colors.slice(0, 10).every((color) => color.startsWith('#')));
});
