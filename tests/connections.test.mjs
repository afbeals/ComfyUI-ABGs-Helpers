import assert from 'node:assert/strict';
import test from 'node:test';

import { navigateToNode, nodeConnections, selectedNode } from '../web/js/connections-graph.mjs';

import { inactiveProjection } from '../web/js/connections-inactive.mjs';
import { setGetPairings, visiblePairingEndpoint } from '../web/js/connections-set-get.mjs';
import { styledSegment } from '../web/js/connections-link-style.mjs';
import { frameBounds } from '../web/js/connections-viewport.mjs';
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

test('projects a mixed inactive chain from either endpoint and leaves normal wires intact', () => {
  const source = { id: 31, outputs: [{ name: 'IMAGE', links: [10, 13] }] };
  const mute = { id: 32, mode: 2, title: 'Muted resize',
    inputs: [{ type: 'IMAGE', link: 10 }], outputs: [{ type: 'IMAGE', links: [11] }] };
  const bypass = { id: 33, mode: 4, title: 'Bypassed upscale',
    inputs: [{ type: 'IMAGE', link: 11 }], outputs: [{ type: 'IMAGE', links: [12] }] };
  const save = { id: 34, inputs: [{ type: 'IMAGE', link: 12 }] };
  const preview = { id: 35, inputs: [{ type: 'IMAGE', link: 13 }] };
  const nodes = [source, mute, bypass, save, preview];
  const links = {
    10: { origin_id: 31, origin_slot: 0, target_id: 32, target_slot: 0, type: 'IMAGE' },
    11: { origin_id: 32, origin_slot: 0, target_id: 33, target_slot: 0, type: 'IMAGE' },
    12: { origin_id: 33, origin_slot: 0, target_id: 34, target_slot: 0, type: 'IMAGE' },
    13: { origin_id: 31, origin_slot: 0, target_id: 35, target_slot: 0, type: 'IMAGE' },
  };
  for (const lookup of [{ links }, { getLink: (id) => links[id] }]) {
    const graph = { nodes, getNodeById: (id) => nodes.find((node) => node.id === id), ...lookup };
    const projection = inactiveProjection(graph);
    assert.deepEqual([...projection.hidden], [10, 11, 12]);
    const shortcut = [...projection.shortcuts.values()][0];
    assert.deepEqual(shortcut.linkIds, [10, 11, 12]);
    assert.deepEqual(shortcut.via.map((step) => step.mode), ['Muted', 'Bypassed']);
    assert.equal(shortcut.muted, true);
    assert.deepEqual(nodeConnections(graph, source, projection).outputs.map((row) => row.endpointId), [35, 34]);
    assert.equal(nodeConnections(graph, save, projection).inputs[0].endpointId, 31);
    assert.equal(nodeConnections(graph, mute, projection).inputs.length, 0);
    assert.equal(nodeConnections(graph, save).inputs[0].endpointId, 33);
  }
});

test('omits dead-end inactive wires and stops on an inactive cycle', () => {
  const a = { id: 1, mode: 4, inputs: [{ type: 'IMAGE', link: 4 }],
    outputs: [{ type: 'IMAGE', links: [5, 6] }] };
  const b = { id: 2, mode: 2, inputs: [{ type: 'IMAGE', link: 5 }],
    outputs: [{ type: 'IMAGE', links: [4] }] };
  const c = { id: 3, inputs: [{ type: 'IMAGE', link: 6 }, { type: 'IMAGE', link: 7 }] };
  const d = { id: 4, mode: 4, inputs: [{ type: 'MASK' }], outputs: [{ type: 'IMAGE', links: [7] }] };
  const nodes = [a, b, c, d];
  const link = (origin_id, target_id, target_slot = 0) => ({ origin_id, origin_slot: 0, target_id, target_slot, type: 'IMAGE' });
  const graph = { nodes, getNodeById: (id) => nodes.find((node) => node.id === id),
    links: { 4: link(2, 1), 5: link(1, 2), 6: link(1, 3), 7: link(4, 3, 1) } };
  const projection = inactiveProjection(graph);
  assert.equal(projection.hidden.size, 4);
  assert.equal(projection.shortcuts.size, 0);
  assert.deepEqual(nodeConnections(graph, c, projection).inputs, []);
});

test('Go to skips an inactive pass-through inside a subgraph when the view is on', () => {
  const { root, child, helper } = graphFixture();
  helper.mode = 4;
  const location = { graph: root, path: [] };
  assert.deepEqual(connectionTargets(location, 1, false).map((target) => target.id), [21, 22]);
  assert.deepEqual(connectionTargets(location, 1, false, true).map((target) => target.id), [12, 22]);
  assert.equal(connectionTargets(location, 2, true, true)[0].id, 11);
  const [shortcut] = inactiveProjection(child).shortcuts.values();
  assert.deepEqual([shortcut.origin_id, shortcut.target_id], [-10, -20]);
});

test('computes Straight elbows, Linear segments, and Spline control points with directional markers', () => {
  const straight = styledSegment([0, 0], [100, 60], 4, 3, 0);
  assert.deepEqual(straight.points, [[0, 0], [10, 0], [50, 0], [50, 60], [90, 60], [100, 60]]);
  assert.deepEqual(straight.center, [50, 30]);
  assert.equal(straight.angle, Math.PI / 2);

  const linear = styledSegment([0, 0], [100, 60], 4, 3, 1);
  assert.deepEqual(linear.points, [[0, 0], [15, 0], [85, 60], [100, 60]]);
  assert.equal(linear.angle, Math.atan2(60, 70));

  const spline = styledSegment([0, 0], [100, 60], 4, 3, 2);
  assert.deepEqual(spline.center, [50, 30]);
  assert.equal(spline.curve.length, 3);
  assert.equal(spline.angle, Math.atan2(120, 200 - Math.hypot(100, 60) / 2));
});

test('frames endpoints within the visible canvas without modifying the selected node', () => {
  const canvasRect = { left: 0, right: 800, top: 0, bottom: 600, width: 800, height: 600 };
  const panelRect = { left: 600, right: 800, top: 0, bottom: 600, width: 200, height: 600 };
  const node = { id: 1 };
  const canvas = {
    selectedItems: new Set([node]),
    canvas: {
      getBoundingClientRect: () => canvasRect,
      ownerDocument: { querySelectorAll: () => [{ getBoundingClientRect: () => panelRect }] },
    },
    animateToBounds(bounds, options) { this.framing = { bounds, ...options }; },
  };
  const bounds = [10, 50, 500, 250];
  assert.equal(frameBounds(canvas, bounds), true);
  assert.deepEqual(canvas.framing, { bounds, viewport: [0, 0, 600, 600] });

  delete canvas.animateToBounds;
  canvas.ds = { offset: [0, 0], scale: 1 };
  assert.equal(frameBounds(canvas, bounds), true);
  assert.equal(canvas.ds.scale, 0.96);
  assert.deepEqual([...canvas.selectedItems], [node]);
});

function setGetFixture() {
  const name = 'ref_image';
  const makeSet = (id) => ({ id, type: 'SetNode', widgets: [{ value: name }], findGetters: () => [] });
  const makeGet = (id, setter) => ({ id, type: 'GetNode', widgets: [{ value: name }], findSetter: () => setter });
  const graph = (nodes) => ({ nodes, getNodeById: (id) => nodes.find((node) => node.id === id) });
  const rootSet = makeSet(1);
  const localGet = makeGet(2, rootSet);
  const childGet = makeGet(3, rootSet);
  const child = graph([childGet]);
  const childHost = { id: 4, title: 'Image Tools', subgraph: child };
  const siblingSet = makeSet(5);
  const siblingGet = makeGet(6, siblingSet);
  const sibling = graph([siblingSet, siblingGet]);
  const siblingHost = { id: 7, title: 'Other Tools', subgraph: sibling };
  const root = graph([rootSet, localGet, childHost, siblingHost]);
  child.rootGraph = root;
  sibling.rootGraph = root;
  return {
    root: { graph: root, path: [] },
    child: { graph: child, path: [{ graph: root, host: childHost }] },
    sibling: { graph: sibling, path: [{ graph: root, host: siblingHost }] },
    rootSet, localGet, childGet, siblingSet, siblingGet, childHost,
  };
}

test('Get/Set pairs use the getter’s resolved Set and preserve its subgraph instance', () => {
  const { root, child, sibling, rootSet, localGet, childGet, siblingSet, siblingGet, childHost } = setGetFixture();
  const rows = setGetPairings(root, rootSet).rows;
  assert.deepEqual(rows.map((row) => row.targets[0].id), [localGet.id, childGet.id]);
  assert.deepEqual(rows[1].targets[0], { ...child, id: childGet.id });
  assert.equal(setGetPairings(child, childGet).rows[0].targets[0].id, rootSet.id);
  assert.equal(setGetPairings(sibling, siblingGet).rows[0].targets[0].id, siblingSet.id);
  assert.equal(visiblePairingEndpoint(root, rows[0].targets[0]), localGet);
  assert.equal(visiblePairingEndpoint(root, rows[1].targets[0]), childHost);
  assert.equal(visiblePairingEndpoint(child, { ...root, id: rootSet.id }), null);
});

test('Get/Set ignores unrelated nodes, reports unresolved channels, and honors local precedence', () => {
  const { root, child, rootSet, childGet } = setGetFixture();
  assert.equal(setGetPairings(root, { type: 'GetNode', widgets: [{ value: 'ref_image' }] }), null);
  childGet.findSetter = () => undefined;
  assert.equal(setGetPairings(child, childGet).message, 'No matching Set in scope.');

  const localSet = { ...rootSet, id: 8 };
  child.graph.nodes.push(localSet);
  childGet.findSetter = () => rootSet;
  assert.equal(setGetPairings(child, childGet).message, 'Multiple matching Sets are in scope.');
  childGet.findSetter = () => localSet;
  assert.equal(setGetPairings(child, childGet).rows[0].targets[0].id, localSet.id);
  assert.deepEqual(setGetPairings(root, rootSet).rows.map((row) => row.targets[0].id), [2]);
});

test('performance refreshes coalesce only while enabled and can be canceled', async (t) => {
  const { coalesceRefresh, setPerformanceEnabled } = await import('../web/js/performance-state.mjs');
  const frames = new Map();
  let nextFrame = 0;
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  t.after(() => {
    setPerformanceEnabled(false);
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });

  let reads = 0;
  const refresh = coalesceRefresh(() => reads++);
  refresh();
  refresh();
  assert.equal(reads, 2);
  setPerformanceEnabled(true);
  refresh();
  refresh();
  assert.equal(frames.size, 1);
  const [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback();
  assert.equal(reads, 3);
  refresh();
  refresh.cancel();
  assert.equal(frames.size, 0);
  refresh();
  setPerformanceEnabled(false);
  refresh();
  assert.equal(frames.size, 0);
  assert.equal(reads, 4);
});
