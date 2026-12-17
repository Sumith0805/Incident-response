"""Fake Hindsight and Groq, so the tests run offline, for free, and never touch real keys."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace as NS

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend import agent  # noqa: E402

FAKE_GROQ_KEY = "gsk_TESTKEY_abcdef123456"
FAKE_HS_KEY = "hs_TESTSECRET_987654"


class FakeHindsight:
    """Keeps documents in a dict, with the same method names the app uses."""

    def __init__(self, store: dict):
        self.store = store

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def create_bank(self, **kw):
        return None

    def retain_batch(self, bank_id, items):
        for it in items:
            self.store[it["document_id"]] = it

    def list_documents(self, bank_id, q=None, limit=100, offset=0):
        ids = [d for d in self.store if not q or q in d]
        page = ids[offset: offset + limit]
        items = [NS(id=i, created_at=None, document_metadata=self.store[i]["metadata"]) for i in page]
        return NS(items=items, total=len(ids))

    def recall(self, bank_id, query, **kw):
        words = {w for w in query.lower().replace(":", " ").split() if len(w) > 4}
        results = []
        for d, it in self.store.items():
            if any(w in it["content"].lower() for w in words):
                results.append(NS(id=d + "-fact", text=it["content"].splitlines()[0], document_id=d,
                                  metadata=it["metadata"], occurred_start=None, mentioned_at=None,
                                  chunk_id="chunk-" + d))
        # one Hindsight "observation" with no metadata: must be skipped
        results.append(NS(id="obs-1", text="observation", document_id=None, metadata=None,
                          occurred_start=None, mentioned_at=None, chunk_id=None))
        chunks = {"chunk-" + d: NS(text=it["content"]) for d, it in self.store.items()}
        return NS(results=results, chunks=chunks)


class FakeGroq:
    """Answers like the real model would, citing the memories it was given."""

    calls: list[dict] = []
    reply: dict | None = None

    def __init__(self, **kw):
        self.chat = NS(completions=NS(create=self.create))

    def create(self, stream=False, **kw):
        FakeGroq.calls.append({"stream": stream, **kw})
        user = kw["messages"][1]["content"]
        ids = [line.split("]")[0][1:] for line in user.splitlines() if line.startswith("[")]
        out = FakeGroq.reply or {
            "memory_summary": "Seen before.",
            "likely_cause": "Likely connection pool exhaustion.",
            "confidence": "medium",
            "fix_steps": [
                {"step": "Route connections through PgBouncer", "source": "memory",
                 "memory_id": ids[0] if ids else None, "evidence": "", "risky": False, "warning": None},
                {"step": "Restart the API pods", "source": "general", "memory_id": None,
                 "risky": True, "warning": "Brief downtime."},
            ],
            "failed_before": [{"attempt": "Raised max_connections", "memory_id": ids[0] if ids else "X", "evidence": ""}],
            "used_memories": [{"memory_id": i, "why_relevant": "same"} for i in ids[:2]]
                             + [{"memory_id": "INC-999", "why_relevant": "invented"}],
            "general_advice": ["Watch pg_stat_activity"],
            "caveat": "Verify first.",
        }
        text = json.dumps(out)
        if stream:
            def gen():
                for _ in range(3):
                    yield NS(choices=[NS(delta=NS(reasoning="thinking", content=None))])
                half = len(text) // 2
                yield NS(choices=[NS(delta=NS(reasoning=None, content=text[:half]))])
                yield NS(choices=[NS(delta=NS(reasoning=None, content=text[half:]))])
            return gen()
        return NS(choices=[NS(message=NS(content=text))])


@pytest.fixture
def store(monkeypatch):
    docs: dict = {}
    monkeypatch.setenv("GROQ_API_KEY", FAKE_GROQ_KEY)
    monkeypatch.setenv("HINDSIGHT_API_KEY", FAKE_HS_KEY)
    monkeypatch.setenv("HINDSIGHT_URL", "https://hindsight.invalid")
    monkeypatch.setattr(agent, "hindsight_client", lambda: FakeHindsight(docs))
    monkeypatch.setattr(agent, "_delete_document", lambda doc_id: docs.pop(doc_id, None))
    monkeypatch.setattr(agent, "_bank_ready", False)
    import groq
    monkeypatch.setattr(groq, "Groq", FakeGroq)
    FakeGroq.calls = []
    FakeGroq.reply = None
    agent._count_cache.update(at=0.0, value=None)
    agent._diagnoses.clear()
    agent._feedback_saved.clear()
    return docs


@pytest.fixture
def client(store):
    from fastapi.testclient import TestClient
    from backend.main import app
    return TestClient(app)
