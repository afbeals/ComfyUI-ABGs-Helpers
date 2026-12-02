"""ComfyUI ABGs Helpers custom node package."""

from .abg_analytics.comfyui import setup_model_analytics

setup_model_analytics()

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
