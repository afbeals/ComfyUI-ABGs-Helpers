import { app } from '../../../scripts/app.js';
import { findNode, navigateToNode, nodeConnections, nodeTitle, selectedNode } from './connections-graph.mjs';
import { inactiveMode } from './connections-inactive.mjs';
import { createLinkHighlighter } from './connections-highlight.mjs';
import { createNavigator, targetLabel } from './connections-navigation.mjs';
import { coalesceRefresh } from './performance-state.mjs';
import { setGetPairings, visiblePairingEndpoint } from './connections-set-get.mjs';

const tabId = 'abg-node-connections-tab';
const panelId = 'abg-node-connections-panel';
const nativePanelSelector = '[data-testid="properties-panel"]';

function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text) item.textContent = text;
  return item;
}

function button(text, className) {
  const item = element('button', className, text);
  item.type = 'button';
  return item;
}

function assetStyle() {
  const link = element('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/connections.css', import.meta.url).href;
  document.head.append(link);
}

const highlighter = createLinkHighlighter(() => app.canvas);
const navigation = createNavigator(() => app.canvas, () => highlighter.clearHighlight());

function action(label, key) {
  const item = button(label, 'abg-connections-go');
  item.dataset.connectionAction = key;
  return item;
}

function drawConnections(container) {
  let previousGraph;
  let previousNode;
  let previousData;

  async function jump(callback) {
    await callback();
    refresh();
  }

  function goButton(rowId, target, text, index) {
    const go = action(text, `go-${rowId}-${index}`);
    go.setAttribute('aria-label', `Go to ${targetLabel(target)}, node #${target.id}`);
    go.title = targetLabel(target);
    go.addEventListener('click', () => void jump(() => navigation.go(target)));
    return go;
  }

  function pairingSection(pairs, location, node) {
    const section = element('section', 'abg-connections-section abg-connections-pairings');
    section.append(element('h3', '', `Get/Set pairings (${pairs.rows.length})`));
    if (pairs.channel) section.append(element('p', 'abg-connections-meta', `Channel · ${pairs.channel}`));
    if (!pairs.rows.length) {
      section.append(element('p', 'abg-connections-meta', pairs.message));
      return section;
    }

    const list = element('ul');
    for (const row of pairs.rows) {
      const entry = element('li', 'abg-connections-row');
      entry.classList.toggle('abg-connections-row-active', Boolean(row.color));
      if (row.color) entry.style.setProperty('--abg-connection-color', row.color);
      const details = button('', 'abg-connections-detail');
      details.dataset.connectionAction = `pairing-${row.id}`;
      details.setAttribute('aria-pressed', String(Boolean(row.color)));
      details.title = 'Highlight the visible Get/Set endpoints';
      details.append(element('strong', '', row.title), element('span', 'abg-connections-meta', row.description));
      const [target] = row.targets;
      details.addEventListener('click', () => {
        highlighter.togglePairing(location.graph, node, row.id, visiblePairingEndpoint(location, target));
        refresh();
      });
      entry.append(details, goButton(`pairing-${row.id}`, target, 'Go to', 0));
      list.append(entry);
    }
    section.append(list);
    return section;
  }

  function rowItem(row, graph, node) {
    const entry = element('li', 'abg-connections-row');
    entry.title = row.linkIds
      ? `Workflow links ${row.linkIds.map((id) => `#${id}`).join(', ')}`
      : `Link #${row.id}`;
    entry.classList.toggle('abg-connections-row-active', Boolean(row.mark));
    if (row.mark) entry.style.setProperty('--abg-connection-color', row.mark.color);

    const details = button('', 'abg-connections-detail');
    details.dataset.connectionAction = `highlight-${row.id}`;
    details.setAttribute('aria-pressed', String(Boolean(row.mark)));
    const pinned = row.mark?.pinned ? ' · Pinned' : '';
    details.append(
      element('strong', '', row.title),
      element('span', 'abg-connections-meta', `${row.remoteSlot} · ${row.type}${row.boundary ? '' : ` · Node #${row.endpointId}`}${pinned}`),
    );
    if (row.inactive) details.append(element('span', 'abg-connections-meta', row.inactive));
    if (row.via) {
      const via = row.upstream ? [...row.via].reverse() : row.via;
      const names = via.map(({ title, mode }) => `${title} (${mode.toLowerCase()})`).join(' → ');
      details.append(element('span', 'abg-connections-meta', `Via ${names}${row.muted ? ' · Visual only' : ''}`));
    }
    const highlight = () => {
      highlighter.toggle(graph, node, row.id, 'highlight');
      refresh();
    };
    details.addEventListener('click', highlight);
    entry.addEventListener('click', (event) => {
      if (!event.target.closest('button, details')) highlight();
    });
    if (row.targets.some((target) => target.graph !== graph)) {
      const destination = row.targets.length === 1 ? targetLabel(row.targets[0]) : `${row.targets.length} destinations`;
      details.append(element('span', 'abg-connections-meta', destination));
    }
    entry.append(details);

    const controls = element('div', 'abg-connections-controls');
    const focus = action('Focus', `focus-${row.id}`);
    focus.setAttribute('aria-pressed', String(Boolean(row.mark?.focused)));
    const endpoint = row.boundary ? row.title : `${row.title}, node #${row.endpointId}`;
    focus.setAttribute('aria-label', `Focus connection to ${endpoint}`);
    focus.addEventListener('click', () => {
      highlighter.toggle(graph, node, row.id, 'focused');
      refresh();
    });
    controls.append(focus);


    if (row.targets.length === 1) {
      controls.append(goButton(row.id, row.targets[0], 'Go to', 0));
    } else if (row.targets.length > 1) {
      const chooser = element('details', 'abg-connections-targets');
      const summary = element('summary', 'abg-connections-go', 'Go to');
      summary.dataset.connectionAction = `chooser-${row.id}`;
      chooser.append(summary);
      const choices = element('div', 'abg-connections-choices');
      row.targets.forEach((target, index) => choices.append(goButton(row.id, target, targetLabel(target), index)));
      chooser.append(choices);
      controls.append(chooser);
    }
    entry.append(controls);
    return entry;
  }

  const refresh = coalesceRefresh(render);

  function render() {
    if (!container.isConnected || container.hidden) return;
    const canvas = app.canvas;
    const graph = canvas?.graph;
    const node = selectedNode(canvas);
    const location = navigation.current();
    const history = navigation.status(location);
    const pairings = setGetPairings(location, node);
    const { marks, projection, skipInactive, pairing } = highlighter.sync();
    if (pairing && !pairings?.rows.some((row) => row.id === pairing.id)) highlighter.clearHighlight();
    const hasMarks = highlighter.hasMarks();
    const focused = [...marks.values()].filter((mark) => mark.focused);
    const canPin = focused.length > 0;
    const canFrame = canPin || [...marks.values()].some((mark) => mark.pinned);
    const allFocusedPinned = canPin && focused.every((mark) => mark.pinned);
    const decorate = (rows, upstream) => rows.map((row) => {
      const mark = marks.get(row.id);
      return {
        ...row,
        mark: mark && { color: mark.color, focused: mark.focused, pinned: mark.pinned },
        inactive: projection ? null : inactiveMode(findNode(graph, row.endpointId)),
        upstream,
        targets: navigation.targets(location, row, upstream, skipInactive),
      };
    });
    if (pairings) {
      for (const row of pairings.rows) {
        if (row.id === pairing?.id) row.color = pairing.color;
      }
    }
    const connections = node && nodeConnections(graph, node, projection);
    const data = node && {
      title: nodeTitle(node),
      id: node.id,
      inactive: inactiveMode(node),
      pairings,
      inputs: decorate(connections.inputs, true),
      outputs: decorate(connections.outputs, false),
    };
    const serialized = JSON.stringify({ data, history, hasMarks, canPin, canFrame, allFocusedPinned, skipInactive }, (key, value) =>
      key === 'targets' ? value.map((target) => [target.id, targetLabel(target)]) : value,
    );
    if (previousGraph === graph && previousNode === node && previousData === serialized) return;
    previousGraph = graph;
    previousNode = node;
    previousData = serialized;

    const oldFocus = container.contains(document.activeElement) ? document.activeElement.dataset.connectionAction : undefined;
    const toolbar = element('div', 'abg-connections-history');
    for (const [label, key] of [['Back', 'back'], ['Forward', 'forward']]) {
      const control = action(label, key);
      control.disabled = !history[key];
      control.addEventListener('click', () => void jump(navigation[key]));
      toolbar.append(control);
    }
    const markActions = element('div', 'abg-connections-mark-actions');
    const frame = action('Frame marked', 'frame');
    frame.disabled = !canFrame;
    frame.title = 'Fit focused and pinned wire endpoints into view';
    frame.addEventListener('click', () => highlighter.frameMarked());
    const pin = action(allFocusedPinned ? 'Unpin focused' : 'Pin focused', 'pin');
    pin.disabled = !canPin;
    pin.title = canPin ? 'Apply to all focused connections in this graph' : 'Focus a connection to pin it';
    pin.addEventListener('click', () => {
      highlighter.pinFocused();
      refresh();
    });
    const clear = action('Clear', 'clear');
    clear.title = 'Clear all focused, pinned, and highlighted connections';
    clear.disabled = !hasMarks;
    clear.addEventListener('click', () => {
      highlighter.clear();
      refresh();
    });
    markActions.append(frame, pin, clear);
    toolbar.append(markActions);
    const filterBar = element('div', 'abg-connections-view');
    const skip = action('Skip inactive nodes', 'skip-inactive');
    skip.setAttribute('aria-pressed', String(skipInactive));
    skip.title = 'Show compatible shortcut wires around muted and bypassed nodes';
    skip.addEventListener('click', () => {
      highlighter.toggleInactiveNodes();
      refresh();
    });
    filterBar.append(skip);
    if (skipInactive) {
      filterBar.append(element('span', 'abg-connections-meta', 'Dashed wires show shortcuts. Muted paths are visual only.'));
    }
    const fragments = [toolbar, filterBar];
    if (!data) {
      fragments.push(element('p', 'abg-connections-meta', 'Select one node to inspect its connections.'));
    } else {
      fragments.push(element('p', 'abg-connections-meta',
        `${data.title} · Node #${data.id}${data.inactive ? ` · ${data.inactive}` : ''}`,
      ));
      if (skipInactive && data.inactive) {
        fragments.push(element('p', 'abg-connections-meta', 'Turn off Skip inactive nodes to inspect this node’s wires.'));
      }
      if (data.pairings) fragments.push(pairingSection(data.pairings, location, node));
      for (const [label, rows] of [['Inputs', data.inputs], ['Outputs', data.outputs]]) {
        const section = element('section', 'abg-connections-section');
        section.append(element('h3', '', `${label} (${rows.length})`));
        if (!rows.length) {
          section.append(element('p', 'abg-connections-meta', `No connected ${label.toLowerCase()}.`));
        } else {
          const portGroups = new Map();
          for (const row of rows) {
            if (!portGroups.has(row.localIndex)) portGroups.set(row.localIndex, []);
            portGroups.get(row.localIndex).push(row);
          }
          for (const group of portGroups.values()) {
            const port = element('div', 'abg-connections-port');
            port.append(element('h4', '', group[0].localSlot));
            const list = element('ul');
            for (const row of group) list.append(rowItem(row, graph, node));
            port.append(list);
            section.append(port);
          }
        }
        fragments.push(section);
      }
    }
    container.replaceChildren(...fragments);
    if (oldFocus !== undefined) {
      const match = [...container.querySelectorAll('[data-connection-action]')].find(
        (item) => item.dataset.connectionAction === oldFocus && !item.disabled,
      );
      if (match) match.closest('details')?.setAttribute('open', '');
      (match ?? container).focus({ preventScroll: true });
    }
  }

  return refresh;
}

function nativeInspector() {
  let attached;
  let pendingFrame = false;

  function mount(tabs, content, host) {
    const tab = button('Connections', 'abg-connections-tab');
    tab.id = tabId;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panelId);

    const panel = element('div', 'abg-connections abg-connections-inspector');
    panel.id = panelId;
    panel.tabIndex = -1;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabId);

    const refresh = drawConnections(panel);
    let previousTab;
    let timer;

    function setOpen(open) {
      if (!open && !panel.hidden && timer !== undefined) highlighter.clearHighlight();
      tab.setAttribute('aria-selected', String(open));
      tab.tabIndex = open ? 0 : -1;
      panel.hidden = !open;
      content.classList.toggle('abg-connections-hide-native', open);
      tabs.classList.toggle('abg-connections-native-tabs', open);
      if (open) {
        previousTab = tabs.querySelector('[aria-selected="true"]:not(.abg-connections-tab)');
        if (previousTab) {
          previousTab.setAttribute('aria-selected', 'false');
          previousTab.tabIndex = -1;
        }
        refresh();
        timer = setInterval(refresh, 200);
      } else {
        if (previousTab?.isConnected && !tabs.querySelector('[aria-selected="true"]')) {
          previousTab.setAttribute('aria-selected', 'true');
          previousTab.tabIndex = 0;
        }
        previousTab = undefined;
        clearInterval(timer);
        refresh.cancel();
        timer = undefined;
      }
    }

    function nativeClick(event) {
      const target = event.target.closest('[role="tab"]');
      if (target && target !== tab && !panel.hidden) setOpen(false);
    }

    tab.addEventListener('click', () => {
      if (panel.hidden) setOpen(true);
    });
    tab.addEventListener('keydown', (event) => {
      const items = [...tabs.querySelectorAll('[role="tab"]')];
      const keys = { ArrowLeft: items.at(-2), ArrowUp: items.at(-2), ArrowRight: items[0], ArrowDown: items[0], Home: items[0], End: tab };
      if (keys[event.key]) {
        event.preventDefault();
        keys[event.key].focus();
      }
    });
    tabs.addEventListener('click', nativeClick, true);
    tabs.append(tab);
    content.after(panel);
    setOpen(false);

    return {
      tabs,
      content,
      tab,
      panel,
      sync() {
        if (!panel.hidden && (!host.contains(panel) || tabs.querySelector('[aria-selected="true"]:not(.abg-connections-tab)'))) {
          setOpen(false);
        }
      },
      destroy() {
        setOpen(false);
        tabs.removeEventListener('click', nativeClick, true);
        tab.remove();
        panel.remove();
      },
    };
  }

  function reconcile() {
    pendingFrame = false;
    const host = document.querySelector(nativePanelSelector);
    const tabs = host?.querySelector('[data-testid="panel-tab-parameters"]')?.closest('[role="tablist"]');
    const header = tabs?.closest('section');
    const content = header?.parentElement === host ? header?.nextElementSibling : null;
    if (attached && (attached.tabs !== tabs || attached.content !== content || !attached.tab.isConnected || !attached.panel.isConnected)) {
      attached.destroy();
      attached = undefined;
    }
    if (tabs && content && !attached) attached = mount(tabs, content, host);
    attached?.sync();
  }

  function schedule() {
    if (pendingFrame) return;
    pendingFrame = true;
    requestAnimationFrame(reconcile);
  }

  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
  reconcile();
}

function setupSidebar() {
  let timer;
  let refresh;
  const manager = app.extensionManager;
  if (typeof manager?.registerSidebarTab === 'function') {
    manager.registerSidebarTab({
      id: 'abg-node-connections',
      title: 'Node Connections',
      tooltip: 'Inspect links to and from the selected node',
      icon: 'pi pi-share-alt',
      type: 'custom',
      render(container) {
        clearInterval(timer);
        refresh?.cancel();
        const panel = element('div', 'abg-connections');
        panel.tabIndex = -1;
        container.replaceChildren(panel);
        refresh = drawConnections(panel);
        refresh();
        timer = setInterval(refresh, 200);
      },
      destroy() {
        highlighter.clearHighlight();
        clearInterval(timer);
        refresh?.cancel();
      },
    });
  }
}

function openDialog() {
  const existing = document.querySelector('.abg-connections-dialog');
  if (existing) { existing.focus(); return; }
  const dialog = element('dialog', 'abg-connections-dialog');
  const close = button('Close', 'abg-connections-go');
  const heading = element('h2', '', 'Node Connections');
  heading.id = 'abg-node-connections-dialog-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const panel = element('div', 'abg-connections');
  panel.tabIndex = -1;
  dialog.append(heading, close, panel);
  document.body.append(dialog);
  const refresh = drawConnections(panel);
  refresh();
  const timer = setInterval(refresh, 200);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    highlighter.clearHighlight();
    clearInterval(timer);
    refresh.cancel();
    dialog.remove();
  }, { once: true });
  // A nonmodal window lets users keep selecting nodes on the canvas.
  dialog.show();
}

app.registerExtension({
  name: 'ABG.Helpers.Connections',
  commands: [{ id: 'ABG.Helpers.Connections.Open', label: 'Node Connections', function: openDialog }],
  menuCommands: [{ path: ['extensions'], commands: ['ABG.Helpers.Connections.Open'] }],
  getNodeMenuItems(node) {
    return [{
      content: 'Node Connections',
      callback() {
        const canvas = app.canvas;
        if (findNode(canvas?.graph, node.id) === node) navigateToNode(canvas, node);
        openDialog();
      },
    }];
  },
  setup() {
    assetStyle();
    navigation.current();
    highlighter.sync();
    nativeInspector();
    setupSidebar();
    if (typeof app.extensionManager?.registerSidebarTab !== 'function') {
      const menu = app.menu?.settingsGroup?.element?.parentElement || document.querySelector('.comfy-menu');
      if (menu) {
        const launcher = button('Node Connections', 'comfy-menu-btn');
        launcher.addEventListener('click', openDialog);
        menu.append(launcher);
      }
    }
  },
});
