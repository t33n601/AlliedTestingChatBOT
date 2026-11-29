"""Photos in the chat: the vision model reads the image, then the normal RAG pipeline answers.
Negative scenarios need no vision model; positive ones are skipped until it is installed."""
import base64
import io

import pytest
import requests

from conftest import BASE_URL, chat

pytestmark = pytest.mark.usefixtures("server_is_up")

Q = [{"role": "user", "content": "What is this about?"}]


def vision_model():
    return requests.get(f"{BASE_URL}/kb/models", timeout=10).json().get("vision")


def png_with_text(lines):
    """A screenshot-like PNG: dark text on white, big enough for the vision model to read."""
    pytest.importorskip("PIL")
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", (900, 120 + 70 * len(lines)), "white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.load_default(size=44)
    except TypeError:            # Pillow < 10.1
        font = ImageFont.load_default()
    for i, line in enumerate(lines):
        draw.text((40, 50 + 70 * i), line, fill="black", font=font)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


@pytest.fixture(scope="module")
def needs_vision():
    if not vision_model():
        pytest.skip("no vision model in Ollama (ollama pull qwen3-vl:8b)")


# ---------------------------------------------------------------- negative

@pytest.mark.negative
def test_models_endpoint_reports_vision_field():
    assert "vision" in requests.get(f"{BASE_URL}/kb/models", timeout=10).json()


@pytest.mark.negative
@pytest.mark.parametrize("image, why", [
    ("not base64 at all!!", "not valid base64"),
    (base64.b64encode(b"just some text, not a picture").decode(), "Unsupported image format"),
    (base64.b64encode(b"%PDF-1.7 fake").decode(), "Unsupported image format"),
], ids=["bad-base64", "text-bytes", "pdf-bytes"])
def test_rejects_invalid_images(image, why):
    r = chat(Q, image=image)
    assert r.status == 400
    assert why in r.error


@pytest.mark.negative
def test_rejects_too_large_image():
    big = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\0" * (9 * 1024 * 1024)).decode()
    r = chat(Q, image=big)
    assert r.status == 400
    assert "too large" in r.error


@pytest.mark.negative
def test_image_without_any_message_is_rejected():
    r = chat([], image=png_with_text(["hello"]))
    assert r.status == 400


# ---------------------------------------------------------------- positive

@pytest.mark.positive
@pytest.mark.llm
def test_screenshot_text_is_read_and_searched(needs_vision):
    img = png_with_text(["Allied Testing", "Mobile Application Testing", "Services and pricing"])
    r = chat([{"role": "user", "content": "What services do you offer for this?"}], image=img, timeout=600)
    assert r.status == 200, r.error
    assert r.events[0] == "vision"
    seen = r.data["vision"]["text"].lower()
    assert "mobile" in seen and "testing" in seen, seen
    assert r.data["vision"]["ms"] > 0
    assert "sources" in r.events and r.data["sources"]["sources"], "the photo text should find KB chunks"
    assert any("mobile" in s["source"] or "mobile" in s["heading"].lower() for s in r.data["sources"]["sources"])
    assert r.answer.strip()
    assert r.data["done"]["timings"]["vision_ms"] > 0


@pytest.mark.positive
@pytest.mark.llm
def test_photo_without_question_gets_an_answer(needs_vision):
    img = png_with_text(["QA Consulting"])
    r = chat([{"role": "user", "content": ""}], image=img, timeout=600)
    assert r.status == 200, r.error
    assert r.data["vision"]["text"]
    assert "done" in r.events and not r.error
