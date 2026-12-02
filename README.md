# ComfyUI ABGs Helpers

A suite of ComfyUI tools with one installation.

- **Node Connections** lists the direct links into and out of the selected node and lets you jump to a connected node.
- **ABG Model Analytics** tracks model usage and provides an inventory and reversible cleanup.

Model Analytics was migrated from [ComfyUI-ABG-Model-Analytics](https://github.com/afbeals/ComfyUI-ABG-Model-Analytics). It retains its routes and database path. Quit ComfyUI and move the old ABG Model Analytics package out of `custom_nodes` before installing Helpers, so it does not register the same routes twice.

## Node Connections

1. Open a workflow and select a node.
2. Open the Properties panel and choose **Connections**. Inputs and outputs are grouped by port. Each row shows the connected node, its port, the data type, and the node ID. Hover over a row for its link ID.
3. Click a row to highlight its wire and outline both endpoints. Toggle **Focus** on as many rows as you want. While any wire is focused, the canvas shows the focused and pinned wires as well as a wire you have temporarily highlighted. The wire, row, and endpoint outlines share a color.
4. Use **Pin focused** next to **Clear** to keep every focused wire highlighted even after you turn Focus off. When every focused wire is pinned, **Unpin focused** removes their pins. Pins and focus remain available when you return to the same graph during the workflow session. Use **Frame marked** to fit the focused and pinned wire endpoints into view without changing the selected node. Click **Clear** at the top to remove all pins, highlights, and focus and restore normal visibility.
5. Use **Go to** to center and select the destination. It follows connections into or out of subgraphs, with a destination menu when a single boundary port feeds several nodes. **Back** and **Forward** retrace those jumps, including across subgraphs.

**Skip inactive nodes** switches the current canvas and Connections list to a view that omits wires touching muted or bypassed nodes. Dashed shortcuts link compatible upstream and downstream ports where the original wiring supports a path. Shortcuts through muted nodes are marked **Visual only** in the list. The toggle changes the display without editing the graph or execution. Turn it off to inspect the original wires. Shortcuts and marked links follow your Straight, Linear, or Spline link setting and draw the selected midpoint marker.

For KJNodes **Get** and **Set** nodes, **Get/Set pairings** shows the channel and its matching nodes. Select a row to outline the endpoints visible on the current canvas. If a Get is inside a child subgraph, the outline marks the subgraph node on the parent canvas. **Go to** opens the paired node, including across subgraphs. Pairing indicators add no wires to the canvas or workflow.

Connections reads the same workflow graph with Nodes 2.0 enabled or disabled. If your frontend has a different inspector or the inspector is closed, open **Node Connections** from the sidebar, Extensions menu, or node context menu. For a shared subgraph with multiple instances, enter through the instance you want to trace so the tab can identify its parent connections.

## Performance tools

Open **Settings → ABGs Helpers → Performance → Enable performance tools**. The toggle is off by default. When enabled, Connections groups duplicate refresh requests within one frame and reads the current graph when it refreshes.

Open **Extensions → Measure UI responsiveness** for a 20-second foreground sample. The panel reports frame gaps and, where the browser supports them, long animation frame timing. You can try hiding wires, reducing animations, or turning off live previews for 30 seconds. End the trial early from the panel. The panel restores the previous value if the trial setting has not changed in the meantime.

## ABG Model Analytics

Personal model usage analytics and reversible cleanup for ComfyUI, including **ComfyUI Desktop on Windows** and custom model directories.

Inspired by [Bennowan’s ComfyUI-Model-Analytics](https://github.com/Bennowan/ComfyUI-Model-Analytics). Credit to Bennowan for the original extension; its non-commercial license conditions are retained. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Try the UI before installing

Open [the standalone interactive preview](preview/index.html) in a browser. It uses the same dashboard code with a sample Windows model library. Search/filter, change settings, select models, review move destinations, simulate trash moves, and restore them. Everything stays in memory; it never accesses real model files. Reload to reset the sample data.

After frontend changes, regenerate it with `python scripts/build_preview.py`.

## What it does

- Discovers model paths from ComfyUI’s live `folder_paths` registry, including extra model paths, Desktop’s custom base directory, and paths added by other nodes. Also scans unregistered subdirectories within the default models tree.
- Tracks each file by its full path, keeping same-named models in different directories separate.
- Shows **Previously used**, **No use recorded** over the full window, **Unknown history**, and **Recently used**. The **LoRAs** shortcut shows LoRAs due for review. Search, category, source, and sorting controls are available in the model inventory. The recency window defaults to 30 days and is configurable.
- Moves only selected files into a configurable trash directory, with an explicit preview of each source and destination. Nothing is moved automatically.
- Preserves `models/<category>/<subfolders>/<filename>` and provides **Trash & history → Restore**.
- Requires ComfyUI’s generation queue to be idle before trashing or restoring.
- Protects/pins models persistently, blocking cleanup in both the UI and backend.
- Lists saved workflow references and warns about affected workflows before moving files.
- Identifies same-name and shadowed copies, with an optional SHA-256 check for identical contents.
- Measures the files currently in trash, including previous trash locations after a settings change.

## Install on Windows ComfyUI Desktop

Use the **data/base directory you selected in Desktop**, which contains your `custom_nodes` directory. Do not install into Desktop’s bundled application resources.

To find the base directory in PowerShell:

```powershell
$desktopConfig = Get-Content (Join-Path $env:APPDATA 'ComfyUI\config.json') -Raw | ConvertFrom-Json
$comfyBase = $desktopConfig.basePath
$comfyBase
```

If your setup has custom node paths beyond that base directory, use the actual `custom_nodes` location shown in ComfyUI’s startup log.

### Install from the supplied ZIP

1. Fully quit ComfyUI Desktop.
2. Extract the ZIP and place its `ComfyUI-ABGs-Helpers` folder inside `<your-base-directory>\custom_nodes\`.
3. Verify the layout is `custom_nodes\ComfyUI-ABG-Model-Analytics\__init__.py`, with no extra nested folder.
4. Restart Desktop. Click the **ABG Model Analytics** chart icon in the sidebar to open the dashboard. Older frontends may show an **Open ABG Model Analytics** button in the sidebar or menu. Modern frontends also offer the Analytics command in the Extensions menu.

No additional Python dependencies should be necessary; ComfyUI already includes `aiohttp`. No GPU libraries are added.

### Install from GitHub after the changes are published

With Git installed, run in PowerShell:

```powershell
$customNodes = Join-Path $comfyBase 'custom_nodes'
if (!(Test-Path $customNodes -PathType Container)) { throw 'Choose your actual custom_nodes directory first.' }
Set-Location $customNodes
git clone https://github.com/afbeals/ComfyUI-ABGs-Helpers.git
```

If the repository is private, authenticate Git using your own GitHub account. No GitHub token is needed by the extension itself. Restart Desktop after installation or updates.

## Configure and clean up

1. Open the dashboard and set **Trash parent directory**, for example `D:\ComfyCleanup`. This is a path on the **Windows computer running ComfyUI**.
2. Set **Recent within (days)** and click **Save settings**. Settings persist across restarts.
3. Check **Directories** to verify every model location you expect is listed. Missing/inaccessible paths and skipped links appear as scan notes.
4. Use **Protect** to pin models you want to keep. Protected models cannot be selected or moved; use the **Protected** tab to review them.
5. Choose a model view, select files, and click **Preview move**. Review the source/destination paths and saved-workflow warnings, then confirm **Move to trash**.
6. Use **Trash & history → Restore** to undo a completed move. Stop running/queued generations before moving or restoring.

For example:

```text
Source:  E:\ComfyUI\models\loras\flux2\example.safetensors
Setting: D:\ComfyCleanup
Target:  D:\ComfyCleanup\trash\models\loras\flux2\example.safetensors
```

Extra model directories follow the same rule when they have a `models` ancestor. If a registered model directory has no `models` ancestor, the extension uses `models/<registered-category>/<path-relative-to-that-directory>`.

When two sources would have the same destination, or a destination already exists, the preview puts the additional file under `trash/collisions/<source-id>-<number>/models/…`. Existing files are never overwritten. Restoring uses the original absolute path recorded in the move journal, even if you later change the trash setting.

Trash must be outside configured model directories. For example, `D:\ComfyCleanup` is suitable; `E:\ComfyUI\models\cleanup` is not. Choose an existing drive with room for cross-drive copies. The extension creates missing subfolders when a move is confirmed.

To add **model source locations**, configure them in ComfyUI/Desktop and restart; the extension reads those settings automatically. Desktop stores its extra model configuration in `%APPDATA%\ComfyUI\extra_models_config.yaml`; standalone installations commonly use `extra_model_paths.yaml`. There is no separate list of model directories to maintain in this extension.

## Protection, saved workflows, and copies

**Protection/pinning:** click **Protect** beside a model to keep it out of cleanup selections. Protection is saved in the database by the file’s full path, survives restarts and replacements at that path, and is rechecked before moving. Changing protection invalidates existing move previews. Manually moving or renaming a file gives it a different path and requires protecting it there.

**Saved workflow references:** expand the details under a model or open **Saved workflows**. The scanner reads JSON workflows under the ComfyUI user directory’s `workflows`, `default/workflows`, and other local user-profile `workflows` directories, including subfolders. To include project or archive workflows, add absolute server paths under **Cleanup settings → Additional workflow folders**. Both UI-format workflows and API-format prompts are supported, including nested subgraphs. The scanner skips linked workflow files, linked subfolders, and files larger than 32 MiB. **Scan coverage** shows the scan time, folders, and warnings.

- **Resolves to this file:** a known loader/input identifies the model category, and ComfyUI resolves its relative filename to this file.
- **Fallback copy:** another file currently has priority for that filename. This copy could be used if the higher-priority file is removed.
- **Possible reference:** a custom/unknown loader or absolute path cannot be attributed with the same confidence.

The saved-workflow dropdown filters the combined inventory. Moving a referenced file shows the workflow names in the confirmation. References are rechecked when the move starts; changed references require a fresh preview. Saved references alone do **not** update last-used timestamps. Unsupported custom loaders, dynamically generated names, unsaved workflows, and missing references may not be identified, so the reference list is not a complete dependency guarantee.

**Same-name and shadowed copies:** the **Copies** view shows models with the same category-relative filename in multiple roots. ComfyUI’s own resolver determines the active location. Expand a row to see the active path and other copies. Different names are kept separate, and matching names do not imply matching contents.

**Exact duplicates:** click **Check exact duplicates** in the Copies view to compare files with equal sizes using SHA-256. This can find identical weights with different filenames. The check reads candidates’ contents, can take time for large models, and caches results until their file identity, size, or modification time changes. It runs only when requested and never deletes or moves files. Hard links can have identical contents without consuming separate physical storage, so duplicate file sizes are not presented as guaranteed reclaimable space.

## How usage is measured

The extension records two kinds of evidence, displayed separately:

- **Loaded:** a successful call to ComfyUI’s `comfy.utils.load_torch_file`. This reports a successful weight-file read, not necessarily a VRAM transfer or a completed generation. Failed loads are not recorded.
- **Workflow reference:** an exact file reference in the output dependency graph of a successful workflow. This refreshes recency even when the model loader is cached. Failed or merely queued workflows do not generate this evidence. Lazy branches can be referenced without being evaluated; this deliberately favors keeping a potentially used file.

The latest of these determines recency. Replacing or modifying a file at the same path resets its observed usage until it is used again, based on its size and modification time. ComfyUI’s own path resolution order identifies the active file when multiple roots contain the same relative name. Ambiguous references across model categories are skipped rather than assigned by basename. A few common loader input names provide category hints.

**Unknown history** means there is no activity record and the full window has not elapsed since tracking began, or tracking is unavailable. After the full window, a file with no record shows **No use recorded in N days**. Tracking starts when this extension is first installed. Filesystem access times are not used, and the original extension’s basename-based history is not imported. Third-party loaders that bypass `load_torch_file`, dynamically generated filenames, embeddings named only in prompt text, or custom cache behavior may not be observed. Treat usage as evidence to review, not a guarantee that a file can be removed.

Supported model files include `.safetensors`, `.gguf`, `.ckpt`, `.pt`, `.pt2`, `.pth`, `.bin`, `.sft`, `.pkl`, `.onnx`, `.engine`, `.tflite`, and additional extensions registered by model categories. Disabled files with a `.disabled` suffix are included. Configuration files, previews, and other sidecars are left in place. Sharded models appear as individual weight files; select the complete set when moving them.

Expand a model’s **Usage counts** for 30- and 90-day successful-run and file-load counts. Each successful run counts once per resolved file. Counts use UTC calendar days, include today, and start when this version is installed.

## Custom node audit

Open **Custom nodes** to review registered node types by pack. Saved-workflow references and last observed activity in a successful run have separate filters. Click a workflow name to inspect its dependencies. Activity history starts when the audit is installed. Frontend-only tools and entries without a confirmed owner have no node usage audit.

Use **Check open workflow** to inspect model and pack references in the active graph, including unsaved edits. **Save baseline** stores the current registered custom node types referenced by saved workflows. After updating or removing a pack, choose **Compare with baseline** to find those workflows that still refer to a node type that is now unavailable. Scan warnings and unverified workflows appear in the comparison.

## File moves and recovery

- On the same volume, moves use a hard link followed by unlinking the original filename, without reading/copying the model’s contents. When hard links are unavailable or the destination is on another drive, a complete copy is flushed to disk and checked for size/source changes before the source is removed.
- A copy failure keeps the source and attempts to clean up its partial destination. Cross-drive operations may take a while; let the confirmation finish.
- Linked files cannot be moved. Nested symlink/junction directories are skipped with a scan note. Explicitly registered roots are resolved to their actual targets, so registering the target directly is supported.
- Restore refuses to replace an existing original file.
- The extension never permanently deletes trash. To reclaim the trash drive’s space, review and empty it yourself. Moving to another folder on the same drive does not free that drive’s space.
- The **Trash** overview card and **Trash & history** tab sum the sizes of regular files actually present in current and previous trash locations, including files placed there manually. Totals update on rescans, moves, and restores. These are logical file sizes, not a measurement of unique allocated disk blocks. Linked contents are skipped, overlapping locations are counted once, and unavailable/partially scanned locations are identified. Changing the trash setting does not move existing trash.
- Each operation is journaled before it starts. After a crash/power loss, a `pending` or `restoring` record may require manual recovery using the displayed original/trash paths. The batch is not a single filesystem transaction: completed files stay moved if a later file fails.

Settings, usage, and the move journal are stored in:

```text
<ComfyUI user directory>/abg-model-analytics/analytics.sqlite3
```

This is separate from the extension’s code and survives code updates. Back it up along with your ComfyUI user directory. Moving the user directory itself requires preserving this database. Model path changes create new identities; old entries are retained for history.

## Update or uninstall

For a Git installation, quit Desktop, run `git pull` inside this extension’s directory, and restart. For a ZIP installation, replace the extension directory with the new version. Restore desired files before uninstalling; removing the extension does not remove the trash or the database.

To uninstall, quit Desktop, move this extension out of `custom_nodes`, and restart. The original Bennowan extension can coexist because API, UI, and storage names are separate; disable it if you no longer want two dashboards.

## Development and verification

Tests use temporary dummy models and do not require a GPU or a ComfyUI installation:

```bash
python -m venv .venv
# Activate .venv using your shell's usual command.
python -m pip install -r requirements.txt ruff playwright
python -m unittest discover -s tests -v
ruff check .
ruff format --check .
node --check web/js/main.js
node --check web/js/connections.js
node --test tests/connections.test.mjs
playwright install chromium
python -m tests.browser_smoke
python -m tests.connections_smoke
python scripts/build_preview.py
python -m tests.preview_smoke
```

The browser smoke test runs the actual dashboard and API against a small ComfyUI host adapter, covering protection, saved workflows, shadowing, exact duplicates, workflow-impact warnings, trash totals, settings, root discovery, preview/cancel, trash/restore, filtering, narrow screens, and keyboard dismissal. A separate browser test exercises the standalone simulated preview. These tests do not establish compatibility with a particular installed Desktop build. The first Windows installation still needs a startup/UI check and a test with one disposable model file.
