import os
from pathlib import Path
import psycopg2

from chunking import split_markdown
from vectorize import DB_DSN


def save_chunk(source, heading, body):
    conn = cur = None
    try:
        conn = psycopg2.connect(DB_DSN)
        conn.autocommit = True
        cur = conn.cursor()

        cur.execute("""
            INSERT INTO kb_chunks (source, heading, body)
            VALUES (%s, %s, %s)
        """, (source, heading, body))

        print("Chunk saved!")

    except Exception as e:
        print("Error:", e)
    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()


def import_folder(folder=Path(__file__).resolve().parent / "knowledge"):
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".md"):
            continue
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            text = f.read()

        source = name[:-3]                  # aboutus.md -> aboutus
        # each heading starts a section; the same splitting as an upload in the UI (chunking.py)
        for heading, body in split_markdown("\n" + text):
            save_chunk(source, heading, body)


# MAIN
if __name__ == "__main__":
    # careful: running this twice inserts every chunk twice
    import_folder()
