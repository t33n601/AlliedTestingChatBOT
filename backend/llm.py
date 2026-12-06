"""Where the text model runs: the local Ollama.

Every step that writes text (rewrite, router, small talk, answer, photo) goes through `chat()`, so the
model behind it can be swapped in one place. An optional local module, llm_cloud.py, takes over when it
is present; without it everything runs in Ollama on this machine.
"""
import requests

try:
    from llm_cloud import CLOUD_MODEL, chat, provider, use_cloud   # noqa: F401
except ImportError:
    CLOUD_MODEL = None

    def use_cloud():
        return False

    def provider():
        return "ollama"

    def chat(ollama_url, json=None, timeout=120, stream=False, **_):
        """POST an Ollama /api/chat body to Ollama."""
        return requests.post(f"{ollama_url}/api/chat", json=json, timeout=timeout, stream=stream)
