import logging

import folder_paths
from server import PromptServer

from .api import register_routes
from .service import Analytics
from .tracker import install_hooks


def setup_model_analytics():
    server = PromptServer.instance

    def queue_idle():
        running, pending = server.prompt_queue.get_current_queue()
        return not running and not pending

    analytics = Analytics(folder_paths, queue_idle=queue_idle)
    register_routes(server.routes, analytics)
    try:
        install_hooks(analytics)
    except Exception:
        logging.getLogger("ABGModelAnalytics").exception(
            "Usage hooks unavailable. Inventory and trash remain available; usage may be incomplete."
        )
