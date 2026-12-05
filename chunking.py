"""Turn an uploaded file into (heading, body) chunks.

Markdown is split on headings, exactly like loader.py does for the knowledge/ folder.
PDF, DOCX and plain text have no reliable headings, so they are split into
paragraph groups of roughly MAX_CHARS characters.
"""
import io
import re
from pathlib import Path

MAX_CHARS = 900
SUPPORTED = {".md", ".markdown", ".txt", ".pdf", ".docx"}


def split_markdown(text):
    """One chunk per heading. Its heading is the whole path of headings above it
    ("Contacts › Moldova Office", "Leadership › Aleksandar Aleksandrich › Head of Serbia Office"),
    so a passage that is only an address or a role still says what it belongs to, both in the
    sources list and in its embedding. Headings with no text of their own make no chunk of their own."""
    chunks, path = [], []
    for n, part in enumerate(text.split("\n#")):
        level = len(part) - len(part.lstrip("#")) + 1          # "## x" was split as "# x": one # was eaten
        lines = part.lstrip("#").strip().split("\n", 1)
        heading = lines[0].strip()
        if not heading:
            continue
        body = lines[1].strip() if len(lines) > 1 else ""
        if n == 0:          # text before the first heading: its first line names it
            title = heading
        else:
            path = [(lvl, h) for lvl, h in path if lvl < level] + [(level, heading)]
            title = " › ".join(h for _, h in path)
        if body:
            chunks.append((title, body))
    return chunks


def split_paragraphs(text, title):
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks, buf = [], ""
    for p in paragraphs:
        if buf and len(buf) + len(p) > MAX_CHARS:
            chunks.append(buf)
            buf = ""
        buf = f"{buf}\n\n{p}" if buf else p
    if buf:
        chunks.append(buf)
    # a heading for each piece: its first line if short, otherwise "<title> · part N"
    out = []
    for i, body in enumerate(chunks, 1):
        first = body.split("\n", 1)[0].strip()
        heading = first if len(first) <= 80 and len(chunks) > 1 and "\n" in body else f"{title} · part {i}"
        out.append((heading, body))
    return out


def extract_text(filename, data: bytes):
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data))
        return "\n\n".join((page.extract_text() or "") for page in reader.pages)
    if ext == ".docx":
        from docx import Document
        doc = Document(io.BytesIO(data))
        return "\n\n".join(p.text for p in doc.paragraphs if p.text.strip())
    return data.decode("utf-8", errors="replace")


def file_to_chunks(filename, data: bytes):
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED:
        raise ValueError(f"Unsupported file type {ext}. Use: {', '.join(sorted(SUPPORTED))}")
    text = extract_text(filename, data).replace("\r\n", "\n")
    title = Path(filename).stem
    if ext in {".md", ".markdown"}:
        chunks = split_markdown("\n" + text)
        if chunks:
            return chunks
    return split_paragraphs(text, title)
