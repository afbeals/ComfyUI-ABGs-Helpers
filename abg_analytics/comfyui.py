import logging

import folder_paths
import nodes
from server import PromptServer

from .api import register_routes
from .service import Analytics
from .tracker import install_hooks


def setup_model_analytics():
    server = PromptServer.instance

    def queue_idle():
        running, pending = server.prompt_queue.get_current_queue()
        return not running and not pending

    def node_catalog():
        registry = {
            key: getattr(node, "RELATIVE_PYTHON_MODULE", None) for key, node in nodes.NODE_CLASS_MAPPINGS.copy().items()
        }
        return registry, tuple(getattr(nodes, "EXTENSION_WEB_DIRS", {}).copy())

    analytics = Analytics(folder_paths, queue_idle=queue_idle, node_catalog=node_catalog)
    register_routes(server.routes, analytics)
    try:
        install_hooks(analytics)
    except Exception:
        analytics.tracking_available = False
        logging.getLogger("ABGModelAnalytics").exception(
            "Usage hooks unavailable. Inventory and trash remain available; usage may be incomplete."
        )
