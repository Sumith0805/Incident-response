"""The real FastAPI app with fake Hindsight and Groq."""

import json

from tests.conftest import FAKE_GROQ_KEY, FAKE_HS_KEY, FakeGroq

PG = "FATAL: sorry, too many clients already (postgres connections)"


def _events(resp):
    return [json.loads(line) for line in resp.text.splitlines() if line.strip()]


def _diagnose(client, text=PG, memory_on=True):
    r = client.post("/api/diagnose/stream", json={"error": text, "memory_on": memory_on})
    assert r.status_code == 200
    ev = _events(r)
    assert ev[-1]["stage"] == "answer", ev[-1]
    return ev


def test_status_reports_missing_keys(client, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "")
    body = client.get("/api/status").json()
    assert "GROQ_API_KEY" in body["missing"]


def test_load_samples_has_no_duplicates(client):
    assert client.post("/api/load-samples").json() == {"saved": 15, "already": 0}
    assert client.post("/api/load-samples").json() == {"saved": 0, "already": 15}
    mems = client.get("/api/memories").json()["memories"]
    assert len(mems) == 15 and all(m["document_id"].startswith("incident-") for m in mems)


def test_empty_error_is_a_400(client):
    r = client.post("/api/diagnose/stream", json={"error": "   ", "memory_on": True})
    assert r.status_code == 400 and "paste" in r.json()["detail"].lower()


def test_stream_shows_recall_before_the_answer(client):
    client.post("/api/load-samples")
    ev = _diagnose(client)
    stages = [e["stage"] for e in ev]
    assert stages[0] == "recalling" and stages[1] == "recalled"
    assert "thinking" in stages and "writing" in stages and "verifying" in stages
    assert stages.index("recalled") < stages.index("answer")
    recalled = ev[1]["memories"]
    assert recalled and all(m["memory_id"] for m in recalled)  # observation skipped
    diag = ev[-1]["diagnosis"]
    used = [m["memory_id"] for m in diag["result"]["used_memories"]]
    assert "INC-999" not in used


def test_memory_off_skips_recall(client):
    client.post("/api/load-samples")
    ev = _diagnose(client, memory_on=False)
    assert ev[0]["stage"] == "skipped_recall"
    assert ev[-1]["diagnosis"]["result"]["used_memories"] == []


def test_compare_runs_answers_one_after_the_other(client):
    client.post("/api/load-samples")
    r = client.post("/api/compare/stream", json={"error": PG})
    ev = _events(r)
    answers = [e for e in ev if e["stage"] == "answer"]
    assert [a["side"] for a in answers] == ["off", "on"]
    assert sum(1 for e in ev if e["stage"] == "recalled") == 1  # recall once
    assert len(FakeGroq.calls) == 2


def test_step_feedback_is_saved_once_with_step_results(client, store):
    client.post("/api/load-samples")
    diag = _diagnose(client)[-1]["diagnosis"]
    body = {"diagnosis_id": diag["id"], "steps": [{"index": 0, "result": "worked"}, {"index": 1, "result": "failed"}]}
    first = client.post("/api/feedback", json=body).json()
    second = client.post("/api/feedback", json=body).json()
    assert first["already_saved"] is False and second["already_saved"] is True
    assert first["memory_id"] == second["memory_id"]
    fb = [d for d in store if d.startswith("feedback-")]
    assert len(fb) == 1
    content = store[fb[0]]["content"]
    assert "WORKED" in content and "Route connections through PgBouncer" in content
    assert "FAILED" in content and "Restart the API pods" in content
    assert store[fb[0]]["metadata"]["result"] == "partly worked"


def test_feedback_needs_a_result(client):
    client.post("/api/load-samples")
    diag = _diagnose(client)[-1]["diagnosis"]
    assert client.post("/api/feedback", json={"diagnosis_id": diag["id"]}).status_code == 400


def test_feedback_for_unknown_answer_is_404(client):
    assert client.post("/api/feedback", json={"diagnosis_id": "nope", "worked": True}).status_code == 404


def test_teach_validation(client):
    assert client.post("/api/teach", json={"problem": "", "worked": "x"}).status_code == 400
    assert client.post("/api/teach", json={"problem": "p", "worked": "", "failed": ""}).status_code == 400
    assert client.post("/api/teach", json={"problem": "p", "worked": "w"}).json()["memory_id"].startswith("TEACH-")


def test_forget_and_reset(client, store):
    client.post("/api/load-samples")
    client.post("/api/teach", json={"problem": "p", "worked": "w"})
    teach_id = next(m["memory_id"] for m in client.get("/api/memories").json()["memories"] if m["kind"] == "teaching")
    assert client.delete(f"/api/memories/{teach_id}").json() == {"forgotten": teach_id}
    assert client.delete(f"/api/memories/{teach_id}").status_code == 404

    client.post("/api/teach", json={"problem": "q", "worked": "w"})
    store.pop("incident-INC-003")
    out = client.post("/api/reset").json()
    assert len(out["removed"]) == 1 and out["restored_incidents"] == 1 and out["incidents"] == 15
    kinds = {m["kind"] for m in client.get("/api/memories").json()["memories"]}
    assert kinds == {"incident"}


def test_llm_failure_becomes_a_safe_stream_error(client, monkeypatch):
    import groq

    class Boom:
        def __init__(self, **kw):
            self.chat = type("C", (), {"completions": type("X", (), {"create": staticmethod(self.fail)})})

        @staticmethod
        def fail(**kw):
            e = Exception(f"429 rate limited for key {FAKE_GROQ_KEY}")
            e.status_code = 429
            raise e

    monkeypatch.setattr(groq, "Groq", Boom)
    r = client.post("/api/diagnose/stream", json={"error": PG, "memory_on": False})
    last = _events(r)[-1]
    assert last["stage"] == "error"
    assert FAKE_GROQ_KEY not in r.text


def test_no_key_ever_appears_in_responses(client):
    client.post("/api/load-samples")
    texts = [
        client.get("/api/status").text,
        client.get("/api/memories").text,
        client.post("/api/diagnose/stream", json={"error": PG, "memory_on": True}).text,
        client.post("/api/feedback", json={"diagnosis_id": "x", "worked": True}).text,
    ]
    for t in texts:
        assert FAKE_GROQ_KEY not in t and FAKE_HS_KEY not in t
