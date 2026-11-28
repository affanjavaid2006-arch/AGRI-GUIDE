"""Persistence: Supabase/Postgres when configured, otherwise in-memory.

Reads and writes always go through a bounded in-memory store first (write-through), so the
API works with zero setup and keeps working if Supabase is slow or misconfigured. Supabase
writes are fire-and-forget background tasks, so they never add latency to a request.
"""
from __future__ import annotations

import asyncio
import logging
import os
from collections import OrderedDict, deque
from datetime import datetime, timezone
from typing import Any, Optional

logger = logging.getLogger(__name__)

ANALYSES_TABLE = "analyses"
CHAT_TABLE = "chat_messages"
MEMORY_MAX_ANALYSES = 5000
DB_TIMEOUT_S = 5.0


class Repository:
    def __init__(self) -> None:
        self._analyses: OrderedDict[str, dict] = OrderedDict()
        self._chats: deque[dict] = deque(maxlen=5000)
        self._tasks: set[asyncio.Task] = set()
        self._sb: Any = None
        self._init_supabase()

    # ------------------------------------------------------------------- setup
    def _init_supabase(self) -> None:
        url = os.getenv("SUPABASE_URL", "").strip()
        key = os.getenv("SUPABASE_KEY", "").strip()
        if not (url and key):
            logger.info("SUPABASE_URL/SUPABASE_KEY not set: using in-memory storage")
            return
        try:
            from supabase import create_client

            self._sb = create_client(url, key)
            logger.info("Supabase storage enabled")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Supabase init failed (%r): using in-memory storage", exc)
            self._sb = None

    @property
    def backend(self) -> str:
        return "supabase" if self._sb is not None else "memory"

    # ----------------------------------------------------------------- helpers
    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)  # keep a reference so it is not garbage-collected
        task.add_done_callback(self._tasks.discard)

    async def _sb_call(self, fn):
        return await asyncio.wait_for(asyncio.to_thread(fn), timeout=DB_TIMEOUT_S)

    async def _persist(self, table: str, row: dict) -> None:
        try:
            await self._sb_call(lambda: self._sb.table(table).insert(row).execute())
        except Exception as exc:  # noqa: BLE001
            logger.warning("Supabase insert into %s failed: %r", table, exc)

    # --------------------------------------------------------------- analyses
    async def save_analysis(
        self,
        *,
        analysis_id: str,
        session_id: str,
        lat: float,
        lon: float,
        crop_id: str,
        likelihood_pct: int,
        hint_level: str,
        telemetry_snapshot: dict,
    ) -> None:
        row = {
            "id": analysis_id,
            "session_id": session_id,
            "lat": lat,
            "lon": lon,
            "crop_id": crop_id,
            "likelihood_pct": likelihood_pct,
            "hint_level": hint_level,
            "telemetry_snapshot": telemetry_snapshot,
        }
        self._analyses[analysis_id] = {**row, "created_at": datetime.now(timezone.utc).isoformat()}
        while len(self._analyses) > MEMORY_MAX_ANALYSES:
            self._analyses.popitem(last=False)
        if self._sb is not None:
            self._spawn(self._persist(ANALYSES_TABLE, row))

    async def get_analysis(self, analysis_id: str) -> Optional[dict]:
        record = self._analyses.get(analysis_id)
        if record is not None:
            return record
        if self._sb is None:
            return None
        try:
            res = await self._sb_call(
                lambda: self._sb.table(ANALYSES_TABLE)
                .select("*")
                .eq("id", analysis_id)
                .limit(1)
                .execute()
            )
            rows = res.data or []
            if rows:
                self._analyses[analysis_id] = rows[0]
                return rows[0]
        except Exception as exc:  # noqa: BLE001
            logger.warning("Supabase lookup failed: %r", exc)
        return None

    # ------------------------------------------------------------------- chat
    async def save_chat_message(
        self,
        *,
        analysis_id: str,
        session_id: str,
        language: str,
        question: str,
        answer: str,
        source: str,
    ) -> None:
        row = {
            "analysis_id": analysis_id,
            "session_id": session_id,
            "language": language,
            "question": question,
            "answer": answer,
            "source": source,
        }
        self._chats.append({**row, "created_at": datetime.now(timezone.utc).isoformat()})
        if self._sb is not None:
            self._spawn(self._persist(CHAT_TABLE, row))


_repo: Optional[Repository] = None


def get_repository() -> Repository:
    global _repo
    if _repo is None:
        _repo = Repository()
    return _repo
