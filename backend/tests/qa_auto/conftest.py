"""Shared helpers for the automated QA suite.

The tests are black-box: they talk to a running KB Helper over HTTP only.
    KB_BASE_URL      server to test (default http://localhost:8091)
    KB_ADMIN_TOKEN   admin token for write endpoints (default: read from .env.local)
"""
import json
import logging
import os
import time
from pathlib import Path
from urllib.parse import urlsplit

import pytest
import requests

import qa_eval
from qa_eval import ChatResult, is_cyrillic, load_dataset, long_gibberish, looks_romanian  # noqa: F401

ROOT = Path(__file__).resolve().parents[3]   # the project root: .env.local lives there
BASE_URL = os.getenv("KB_BASE_URL", "http://localhost:8091").rstrip("/")
QA_HEADERS = {"X-KB-Client": "qa-auto"}     # shows up as tag client:qa-auto in Langfuse


def read_env_local(name):
    f = ROOT / ".env.local"
    if not f.is_file():
        return ""
    for line in f.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition("=")
        if key.strip() == name:
            return value.strip().strip('"').strip("'")
    return ""


ADMIN_TOKEN = os.getenv("KB_ADMIN_TOKEN") or read_env_local("KB_ADMIN_TOKEN")


# ---------------------------------------------------------------- live report in the terminal
# pytest.ini turns on log_cli: under every test name the terminal shows what the test checks,
# each HTTP request it sends, each question, the answer, the sources and every check (✓ / ✗).
# Quiet run: pytest --log-cli-level=WARNING (or -p no:logging).

log = logging.getLogger("qa")


def secret_free(text):
    text = str(text)
    return text.replace(ADMIN_TOKEN, "***") if ADMIN_TOKEN else text


def short(value, n=140):
    """One line, long strings (answers, base64 photos) cut to n characters."""
    if isinstance(value, (dict, list)):
        def cut(v):
            if isinstance(v, bytes):
                v = v.decode("utf-8", "replace")
            if isinstance(v, str) and len(v) > 60:
                return v[:40] + f"…(+{len(v) - 40} chars)"
            if isinstance(v, dict):
                return {k: cut(x) for k, x in v.items()}
            if isinstance(v, list):
                return [cut(x) for x in v[:6]] + ([f"…+{len(v) - 6}"] if len(v) > 6 else [])
            return v
        value = json.dumps(cut(value), ensure_ascii=False, default=repr)
    text = " ".join(secret_free(value).split())
    return text if len(text) <= n else text[:n] + "…"


def _log_requests():
    """Every HTTP request made by a test (requests.get/post/... or qa_eval.chat) is logged."""
    original = requests.Session.request

    def request(self, method, url, *args, **kwargs):
        t0 = time.perf_counter()
        body = kwargs.get("json")
        if body is None and kwargs.get("files"):
            files = kwargs["files"]
            files = files.values() if isinstance(files, dict) else [f[1] for f in files]
            body = {"files": [f[0] if isinstance(f, tuple) else "(file)" for f in files]}
        try:
            r = original(self, method, url, *args, **kwargs)
        except Exception as e:
            log.info("  HTTP    %s %s → %s", method.upper(), urlsplit(url).path, type(e).__name__)
            raise
        ms = int((time.perf_counter() - t0) * 1000)
        q = urlsplit(url).query
        try:
            took = "stream opened, full time in EVENTS" if kwargs.get("stream") else f"{ms} ms"
            log.info("  HTTP    %s %s%s → %s  (%s)%s", method.upper(), urlsplit(url).path, f"?{q}" if q else "",
                     r.status_code, took, f"\n          body: {short(body, 200)}" if body is not None else "")
        except Exception as e:
            log.info("  (report error: %s)", e)
        return r

    requests.Session.request = request


_log_requests()


def never_fails(fn):
    """The report must never change a test's result."""
    def wrapper(*args, **kwargs):
        try:
            fn(*args, **kwargs)
        except Exception as e:
            log.info("  (report error: %s)", e)
    return wrapper


def pytest_runtest_setup(item):
    """Before each test: what it checks (its docstring, or its name in words) and its parameters."""
    never_fails(_log_test_header)(item)


def _log_test_header(item):
    doc = (getattr(item.function, "__doc__", None) or "").strip().splitlines()
    what = doc[0] if doc else item.function.__name__.removeprefix("test_").replace("_", " ")
    log.info("  WHAT    %s", what)
    params = getattr(item, "callspec", None)
    if params:
        shown = {k: v for k, v in params.params.items() if k != "case"}
        if shown:
            log.info("  PARAMS  %s", short(shown, 200))


@never_fails
def log_chat(messages, extra, res):
    """A question to the bot and everything that came back."""
    for m in messages[:-1]:
        log.info("  HISTORY %s: %s", m.get("role"), short(m.get("content"), 120))
    if messages:
        log.info("  ASK     %s", short(messages[-1].get("content", "(no content field)") or "(empty)", 200))
    opts = {k: v for k, v in extra.items() if k != "image"}
    if "image" in extra:
        opts["image"] = f"{len(extra['image']) * 3 // 4 // 1024} KB"
    if opts:
        log.info("  OPTIONS %s", short(opts, 200))
    if res.status != 200:
        log.info("  RESULT  HTTP %s: %s", res.status, short(res.error, 200))
        return
    names = [e for e in res.events if e not in ("think", "token")]
    log.info("  EVENTS  %s  (%.1f s)", " → ".join(dict.fromkeys(names)), res.ms / 1000)
    if "vision" in res.data and res.data["vision"].get("text"):
        log.info("  PHOTO   %s", short(res.data["vision"]["text"], 200))
    if "rewrite" in res.data:
        log.info("  SEARCH  %s", short(res.data["rewrite"]["query"], 200))
    for i, s in enumerate(res.sources, 1):
        log.info("  SOURCE  [%d] %s / %s  (%.0f%%)", i, s["source"], s["heading"], s["score"] * 100)
    if "no_answer" in res.events:
        log.info("  ANSWER  (not in the knowledge base: best match %.0f%%)",
                 res.data["no_answer"]["best_score"] * 100)
    elif res.answer:
        log.info("  ANSWER  %s", short(res.answer, 300))
    if res.error:
        log.info("  ERROR   %s", short(res.error, 200))


def dataset_params(kind):
    """pytest params for every case of one type; known defects become xfail."""
    params = []
    for case in load_dataset():
        if case["type"] != kind:
            continue
        marks = [getattr(pytest.mark, kind)]
        if case.get("expected_intent") != "rejected":
            marks.append(pytest.mark.llm)
        if case.get("known_issue"):
            marks.append(pytest.mark.xfail(reason=f"known defect {case['known_issue']}", strict=False))
        params.append(pytest.param(case, id=case["id"], marks=marks))
    return params


def chat(messages, timeout=300, **extra):
    """POST /kb/chat/stream to the server under test and collect the Server-Sent Events."""
    res = qa_eval.chat(BASE_URL, messages, timeout=timeout, headers=QA_HEADERS, **extra)
    log_chat(messages, extra, res)
    return res


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL


@pytest.fixture(scope="session")
def server_is_up():
    """Use with pytestmark = pytest.mark.usefixtures("server_is_up") in modules that need the API."""
    try:
        requests.get(f"{BASE_URL}/kb/stats", timeout=5).raise_for_status()
    except Exception as e:
        pytest.exit(f"KB Helper is not running at {BASE_URL} ({e}). Start it with ./kbhelper", returncode=2)


@pytest.fixture(scope="session")
def admin_headers():
    return {"X-Admin-Token": ADMIN_TOKEN} if ADMIN_TOKEN else {}


@pytest.fixture(scope="session")
def admin_required():
    return requests.get(f"{BASE_URL}/kb/stats", timeout=5).json().get("admin_required", False)


# ---------------------------------------------------------------- dataset checks

def check_case(case):
    """Run one dataset case against the API and assert every check of it (see qa_eval.evaluate).
    The Quality page in the UI runs exactly the same checks."""
    log.info("  CASE    %s · %s · %s · expect: %s", case["id"], case["type"], case.get("category", "-"),
             case["expected_intent"])
    messages, extra = qa_eval.build_request(case)
    res = chat(messages, **extra)
    checks = qa_eval.evaluate(case, res, ADMIN_TOKEN)
    never_fails(lambda: [log.info("  CHECK   %s %s%s", "✓" if c["ok"] else "✗", c["name"],
                                  f": {short(c['detail'], 160)}" if c.get("detail") else "") for c in checks])()
    failed = [c for c in checks if not c["ok"]]
    assert not failed, f"{case['id']}: " + "; ".join(f"{c['name']}: {c['detail']}" for c in failed)
    return res
