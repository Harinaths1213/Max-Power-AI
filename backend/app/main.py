import base64
import binascii
import json
from contextlib import contextmanager
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

APP_DIR = Path(__file__).resolve().parent
DEFAULT_DB = APP_DIR.parent / "data" / "maxpower.db"
DB_PATH = Path(os.environ.get("DATABASE_PATH", str(DEFAULT_DB)))
IS_RENDER = os.environ.get("RENDER", "").strip().lower() == "true"
DEFAULT_RENDER_OLLAMA_BASE_URL = "https://dorsal-placate-jockey.ngrok-free.dev"
OLLAMA_BASE_URL = os.environ.get(
    "OLLAMA_BASE_URL",
    DEFAULT_RENDER_OLLAMA_BASE_URL if IS_RENDER else "http://localhost:11434",
).rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:7b").strip().lstrip("-").strip()
OLLAMA_KEEP_ALIVE = os.environ.get("OLLAMA_KEEP_ALIVE", "15m")
OLLAMA_NUM_CTX = int(os.environ.get("OLLAMA_NUM_CTX", "4096"))
OLLAMA_NUM_PREDICT = int(os.environ.get("OLLAMA_NUM_PREDICT", "512"))

app = FastAPI(title="Max Power AI", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "https://falling-bread-5a11.harinaths1312.workers.dev", "https://max-power-ai.pages.dev"],
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_private_network=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def now_utc() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect_db() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    connection = connect_db()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_db() -> None:
    with db_session() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL DEFAULT 'New chat',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                image_data TEXT,
                image_mime_type TEXT,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_messages_conversation
                ON messages(conversation_id, id);
            """
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(messages)").fetchall()}
        if "image_data" not in columns:
            connection.execute("ALTER TABLE messages ADD COLUMN image_data TEXT")
        if "image_mime_type" not in columns:
            connection.execute("ALTER TABLE messages ADD COLUMN image_mime_type TEXT")


@app.on_event("startup")
def on_startup() -> None:
    init_db()


class ChatRequest(BaseModel):
    conversation_id: int
    message: str = Field(min_length=1, max_length=16000)


class SaveGeneratedImageRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=16000)
    image_data: str = Field(min_length=1, max_length=12000000)
    mime_type: str = Field(default="image/jpeg", max_length=40)


def conversation_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "model": OLLAMA_MODEL}


@app.get("/")
def root() -> dict[str, str]:
    return {"name": "Max Power AI API", "status": "ok", "health": "/api/health"}


@app.get("/api/conversations")
def list_conversations() -> list[dict[str, Any]]:
    with db_session() as connection:
        rows = connection.execute(
            "SELECT id, title, created_at, updated_at "
            "FROM conversations ORDER BY updated_at DESC, id DESC"
        ).fetchall()
    return [conversation_dict(row) for row in rows]


@app.post("/api/conversations")
def create_conversation() -> dict[str, Any]:
    timestamp = now_utc()
    with db_session() as connection:
        cursor = connection.execute(
            "INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)",
            ("New chat", timestamp, timestamp),
        )
        row = connection.execute(
            "SELECT id, title, created_at, updated_at FROM conversations WHERE id = ?",
            (cursor.lastrowid,),
        ).fetchone()
    return conversation_dict(row)


@app.get("/api/conversations/{conversation_id}/messages")
def get_messages(conversation_id: int) -> list[dict[str, Any]]:
    with db_session() as connection:
        exists = connection.execute(
            "SELECT 1 FROM conversations WHERE id = ?", (conversation_id,)
        ).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Conversation not found")
        rows = connection.execute(
            "SELECT id, role, content, created_at, image_data, image_mime_type FROM messages "
            "WHERE conversation_id = ? ORDER BY id ASC",
            (conversation_id,),
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/conversations/{conversation_id}/images")
def save_generated_image(conversation_id: int, request: SaveGeneratedImageRequest) -> dict[str, Any]:
    if request.mime_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Unsupported image format")
    try:
        image_bytes = base64.b64decode(request.image_data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="Invalid image data")
    if len(image_bytes) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Generated image is too large to save")
    timestamp = now_utc()
    prompt = request.prompt.strip()
    assistant_content = "Here is your generated image."
    with db_session() as connection:
        conversation = connection.execute("SELECT title FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if not conversation:
            raise HTTPException(status_code=404, detail="Conversation not found")
        count = connection.execute("SELECT COUNT(*) FROM messages WHERE conversation_id = ?", (conversation_id,)).fetchone()[0]
        connection.execute("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)", (conversation_id, prompt, timestamp))
        cursor = connection.execute(
            "INSERT INTO messages (conversation_id, role, content, created_at, image_data, image_mime_type) VALUES (?, 'assistant', ?, ?, ?, ?)",
            (conversation_id, assistant_content, timestamp, request.image_data, request.mime_type),
        )
        title = conversation["title"]
        if count == 0:
            title = " ".join(prompt.split())
            if len(title) > 44:
                title = title[:41].rstrip() + "..."
        connection.execute("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?", (title, timestamp, conversation_id))
    return {"id": cursor.lastrowid, "role": "assistant", "content": assistant_content, "created_at": timestamp, "image_data": request.image_data, "image_mime_type": request.mime_type}


@app.delete("/api/conversations/{conversation_id}")
def delete_conversation(conversation_id: int) -> dict[str, bool]:
    with db_session() as connection:
        cursor = connection.execute(
            "DELETE FROM conversations WHERE id = ?", (conversation_id,)
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Conversation not found")
    return {"deleted": True}


def sse_event(name: str, payload: dict[str, Any]) -> str:
    return f"event: {name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.post("/api/chat/stream")
async def stream_chat(request: ChatRequest) -> StreamingResponse:
    prompt = request.message.strip()
    if not prompt:
        raise HTTPException(status_code=422, detail="Message cannot be empty")

    timestamp = now_utc()
    with db_session() as connection:
        conversation = connection.execute(
            "SELECT id, title FROM conversations WHERE id = ?",
            (request.conversation_id,),
        ).fetchone()
        recovered_conversation = conversation is None
        if recovered_conversation:
            cursor = connection.execute(
                "INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)",
                ("New chat", timestamp, timestamp),
            )
            conversation = {"id": cursor.lastrowid, "title": "New chat"}
        conversation_id = conversation["id"]

        count = connection.execute(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?",
            (conversation_id,),
        ).fetchone()[0]
        connection.execute(
            "INSERT INTO messages (conversation_id, role, content, created_at) "
            "VALUES (?, 'user', ?, ?)",
            (conversation_id, prompt, timestamp),
        )
        title = conversation["title"]
        if count == 0:
            title = " ".join(prompt.split())
            if len(title) > 44:
                title = title[:41].rstrip() + "..."
        connection.execute(
            "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
            (title, timestamp, conversation_id),
        )
        history = connection.execute(
            "SELECT role, content FROM messages WHERE conversation_id = ? "
            "ORDER BY id DESC LIMIT 12",
            (conversation_id,),
        ).fetchall()

    messages = [
        {"role": row["role"], "content": row["content"]}
        for row in reversed(history)
    ]

    async def generate():
        if recovered_conversation:
            yield sse_event("conversation", {
                "id": conversation_id,
                "title": title,
                "created_at": timestamp,
                "updated_at": timestamp,
            })

        answer_parts: list[str] = []
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(180.0), headers={"ngrok-skip-browser-warning": "1"}) as client:
                async with client.stream(
                    "POST",
                    OLLAMA_BASE_URL + "/api/chat",
                    json={
                        "model": OLLAMA_MODEL,
                        "messages": messages,
                        "stream": True,
                        "keep_alive": OLLAMA_KEEP_ALIVE,
                        "options": {
                            "num_ctx": OLLAMA_NUM_CTX,
                            "num_predict": OLLAMA_NUM_PREDICT,
                        },
                    },
                ) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        content = chunk.get("message", {}).get("content", "")
                        if content:
                            answer_parts.append(content)
                            yield sse_event("token", {"token": content})
                        if chunk.get("done"):
                            break

            answer = "".join(answer_parts).strip()
            if not answer:
                answer = "The model returned an empty response. Please try again."
                yield sse_event("token", {"token": answer})
            finished_at = now_utc()
            with db_session() as connection:
                connection.execute(
                    "INSERT INTO messages "
                    "(conversation_id, role, content, created_at) VALUES (?, 'assistant', ?, ?)",
                    (conversation_id, answer, finished_at),
                )
                connection.execute(
                    "UPDATE conversations SET updated_at = ? WHERE id = ?",
                    (finished_at, conversation_id),
                )
            yield sse_event("done", {"ok": True})
        except (httpx.HTTPError, json.JSONDecodeError, OSError):
            message = (
                f"Could not reach the Ollama server at {OLLAMA_BASE_URL}. "
                "Make sure this PC is online, Ollama is running, and its tunnel is active."
            )
            yield sse_event("error", {"message": message})

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )

