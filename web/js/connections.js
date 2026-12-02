import { app } from '../../../scripts/app.js';
import { findNode, navigateToNode, nodeConnections, nodeTitle, selectedNode } from './connections-graph.mjs';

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

function drawConnections(container) {
  let previousGraph;
  let previousNode;
  let previousData;
  let rendered = false;

  function refresh() {
    const canvas = app.canvas;
    const graph = canvas?.graph;
    const node = selectedNode(canvas);
    const data = node && { title: nodeTitle(node), id: node.id, ...nodeConnections(graph, node) };
    const serialized = JSON.stringify(data);
    if (rendered && previousGraph === graph && previousNode === node && previousData === serialized) return;
    previousGraph = graph;
    previousNode = node;
    previousData = serialized;
    rendered = true;

    if (!data) {
      container.replaceChildren(element('p', 'abg-connections-meta', 'Select one node to inspect its connections.'));
      return;
    }

    const focusedLink = container.contains(document.activeElement) ? document.activeElement.dataset.navigateLink : undefined;
    const fragments = [element('p', 'abg-connections-meta', `${data.title} · Node #${data.id}`)];
    for (const [label, rows] of [['Inputs', data.inputs], ['Outputs', data.outputs]]) {
      const section = element('section', 'abg-connections-section');
      section.append(element('h3', '', `${label} (${rows.length})`));
      if (!rows.length) {
        section.append(element('p', 'abg-connections-meta', `No connected ${label.toLowerCase()}.`));
      } else {
        const list = element('ul');
        for (const row of rows) {
          const entry = element('li', 'abg-connections-row');
          const details = element('div', 'abg-connections-detail');
          details.append(
            element('strong', '', row.title),
            element('span', '', label === 'Inputs'
              ? `${row.remoteSlot} → ${row.localSlot}`
              : `${row.localSlot} → ${row.remoteSlot}`),
            element('span', 'abg-connections-meta', `${row.type} · Node #${row.endpointId} · Link #${row.id}`),
          );
          entry.append(details);
          if (row.canNavigate) {
            const go = button('Go to', 'abg-connections-go');
            go.dataset.navigateLink = String(row.id);
            go.setAttribute('aria-label', `Go to ${row.title}, node #${row.endpointId}`);
            go.addEventListener('click', () => {
              const current = app.canvas;
              if (current?.graph === graph) navigateToNode(current, findNode(graph, row.endpointId));
              refresh();
              if (!go.isConnected) container.focus({ preventScroll: true });
            });
            entry.append(go);
          }
          list.append(entry);
        }
        section.append(list);
      }
      fragments.push(section);
    }
    container.replaceChildren(...fragments);
    if (focusedLink !== undefined) {
      const match = [...container.querySelectorAll('[data-navigate-link]')].find(
        (item) => item.dataset.navigateLink === focusedLink,
      );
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
        const panel = element('div', 'abg-connections');
        panel.tabIndex = -1;
        container.replaceChildren(panel);
        const refresh = drawConnections(panel);
        refresh();
        timer = setInterval(refresh, 200);
      },
      destroy() {
        clearInterval(timer);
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
    clearInterval(timer);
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
