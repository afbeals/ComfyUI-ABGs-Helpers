"""Read-only dependency audit for registered custom nodes."""

from collections import defaultdict
from datetime import datetime

from .inventory import path_key


def activity_status(last_seen, tracking_since, available, timestamp, days):
    window = days * 86400
    if last_seen:
        return "recent" if (timestamp - datetime.fromisoformat(last_seen)).total_seconds() <= window else "stale"
    if available and tracking_since and (timestamp - datetime.fromisoformat(tracking_since)).total_seconds() >= window:
        return "unobserved"
    return "unknown"


def owner(module):
    if isinstance(module, str) and module.startswith("custom_nodes."):
        return module.removeprefix("custom_nodes.") or None
    return None


def pack_audit(registry, web_packs, workflows, history, settings, available, timestamp):
    references = defaultdict(list)
    for workflow in workflows:
        for node_type in workflow["node_types"]:
            if node_type in registry:
                references[node_type].append(workflow["path"])
    packs = defaultdict(list)
    unknown = []
    since = settings["audit_tracking_since"]
    for node_type, module in sorted(registry.items(), key=lambda entry: entry[0].casefold()):
        pack = owner(module)
        if not pack:
            if not module:
                unknown.append(node_type)
            continue
        last = history.get(node_type)
        packs[pack].append(
            {
                "type": node_type,
                "last_seen": last,
                "status": activity_status(last, since, available, timestamp, settings["stale_days"]),
                "workflows": references[node_type],
            }
        )
    return {
        "packs": [{"name": name, "nodes": packs[name]} for name in sorted(packs, key=str.casefold)],
        "frontend_or_unmapped": sorted(set(web_packs) - packs.keys(), key=str.casefold),
        "unknown_owners": unknown,
        "tracking_available": available,
        "tracking_since": since,
    }


def build_baseline(registry, scan):
    workflows = {}
    for workflow in scan["workflows"]:
        types = {key: pack for key in workflow["node_types"] if (pack := owner(registry.get(key)))}
        if types:
            workflows[path_key(workflow["path"])] = {"name": workflow["name"], "node_types": types}
    return {"created_at": scan["scanned_at"], "workflows": workflows, "warnings": scan["warnings"]}


def compare_baseline(baseline, registry, scan):
    current = {path_key(workflow["path"]): workflow for workflow in scan["workflows"]}
    missing = []
    unchecked = []
    for path, before in baseline["workflows"].items():
        workflow = current.get(path)
        if workflow is None:
            unchecked.append(before["name"])
            continue
        for node_type in workflow["node_types"]:
            pack = before["node_types"].get(node_type)
            if pack and node_type not in registry:
                missing.append(
                    {
                        "path": workflow["path"],
                        "name": workflow["name"],
                        "node_types": workflow["node_types"],
                        "type": node_type,
                        "pack": pack,
                    }
                )
    warnings = [*baseline["warnings"], *scan["warnings"]]
    return {"missing": missing, "unchecked": unchecked, "warnings": list(dict.fromkeys(warnings))}
