"""Read-only calendar ledger aggregation, metrics, scope and isolation tests."""

from datetime import datetime, timedelta, timezone
from typing import cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import insert
from test_work import client as client_fixture
from test_work import payload

from todo_backend.modules.work import calendar_ledger as ledger_mod
from todo_backend.modules.work import daily_follow_up as follow_mod
from todo_backend.modules.work.repository import deletions

client = client_fixture


def _create(
    client: TestClient, kind: str, parent: str | None = None, **extra: object
) -> dict[str, object]:
    body = {**payload(kind, parent), **extra}
    response = client.post("/api/items", json=body)
    assert response.status_code == 200, response.text
    return cast(dict[str, object], response.json())


def _edit(client: TestClient, item: dict[str, object], **patch: object) -> dict[str, object]:
    body = {k: v for k, v in item.items() if k not in ("id", "version")}
    body.update(operation_id=str(uuid4()), expected_version=item["version"], **patch)
    response = client.put(f"/api/items/{item['id']}", json=body)
    assert response.status_code == 200, response.text
    return cast(dict[str, object], response.json())


def test_calendar_ledger_metrics_followups_changes_and_focus(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fixed_now = datetime(2026, 11, 25, 10, 0, tzinfo=timezone(timedelta(hours=8)))
    monkeypatch.setattr(ledger_mod, "beijing_now", lambda: fixed_now)

    goal = _create(client, "goal", name="年度目标")
    module = _create(client, "module", str(goal["id"]), name="交付模块")
    thing = _create(
        client,
        "thing",
        str(module["id"]),
        name="供应商系统接入",
        owner="李四",
        status="working",
        planStart="2026-10-20",
        planEnd="2026-11-10",
    )
    # Two postponements: 11-10 -> 11-15 -> 11-20 (delay 10d, 2 changes, overdue 5d on 11-25).
    thing = _edit(client, thing, planEnd="2026-11-15", plan_change_reason="对方文档延迟")
    thing = _edit(client, thing, planEnd="2026-11-20", plan_change_reason="联调环境不可用")
    att = client.post(
        f"/api/items/{thing['id']}/attention",
        json=dict(operation_id=str(uuid4()), expected_version=thing["version"], enabled=True),
    )
    assert att.status_code == 200

    event = _create(
        client,
        "event",
        str(thing["id"]),
        name="接口联调",
        owner="李四",
        status="working",
        planStart="2026-11-01",
        planEnd="2026-11-20",
    )
    monkeypatch.setattr(
        follow_mod,
        "beijing_now",
        lambda: datetime(2026, 11, 18, 16, 5, tzinfo=timezone(timedelta(hours=8))),
    )
    fu = client.post(
        f"/api/items/{event['id']}/daily-follow-ups",
        json={
            "operation_id": str(uuid4()),
            "expected_version": event["version"],
            "expected_revision": 0,
            "day": "2026-11-18",
            "content": "鉴权通过，订单接口待修复",
            "skip_ai": True,
        },
    )
    assert fu.status_code == 200, fu.text

    res = client.get("/api/calendar-ledger?month=2026-11")
    assert res.status_code == 200
    assert res.headers.get("cache-control") == "private, no-store"
    body = res.json()
    assert body["today"] == "2026-11-25"
    assert body["month"] == "2026-11"
    assert body["prev_month"] == "2026-10"
    assert body["next_month"] == "2026-12"
    assert len(body["days"]) % 7 == 0
    assert body["days"][0] == {"day": "2026-10-26", "in_month": False}
    assert any(d == {"day": "2026-11-25", "in_month": True} for d in body["days"])
    assert len(body["things"]) == 1

    row = body["things"][0]
    assert row["id"] == thing["id"]
    assert row["owner"] == "李四"
    assert row["focus"] is True
    assert row["baseline_end"] == "2026-11-10"
    assert row["metrics"] == {
        "delay_days": 10,
        "change_count": 2,
        "overdue_days": 5,
        "has_delay": True,
    }
    assert row["month_followup_count"] == 1
    assert row["last_followup_day"] == "2026-11-18"
    assert len(row["events"]) == 1
    assert row["events"][0]["followups"][0]["day"] == "2026-11-18"
    assert row["events"][0]["followups"][0]["content"] == "鉴权通过，订单接口待修复"

    dec = client.get("/api/calendar-ledger?month=2026-12").json()
    assert dec["month"] == "2026-12"
    assert dec["things"][0]["month_followup_count"] == 0
    assert dec["things"][0]["last_followup_day"] == "2026-11-18"
    assert dec["things"][0]["events"][0]["followups"] == []


def test_calendar_ledger_validation_deletion_and_isolation(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/api/calendar-ledger?month=2026-13").status_code == 422
    assert client.get("/api/calendar-ledger?month=bad").status_code == 422
    assert (
        client.get("/api/calendar-ledger", headers={"Origin": "https://example.com"}).status_code
        == 403
    )

    goal = _create(client, "goal", name="目标A")
    module = _create(client, "module", str(goal["id"]), name="模块A")
    thing = _create(
        client,
        "thing",
        str(module["id"]),
        name="未排期事情",
        status="notStarted",
    )
    default_res = client.get("/api/calendar-ledger")
    assert default_res.status_code == 200
    body = default_res.json()
    assert len(body["things"]) == 1
    assert body["things"][0]["metrics"]["delay_days"] is None
    assert body["things"][0]["metrics"]["has_delay"] is False

    monkeypatch.setenv("TODO_OWNER_ID", "another")
    assert client.get("/api/calendar-ledger").json()["things"] == []
    monkeypatch.setenv("TODO_OWNER_ID", "personal")

    with cast(FastAPI, client.app).state.engine.begin() as conn:
        conn.execute(
            insert(deletions).values(
                id=str(uuid4()),
                account="personal",
                item_id=str(thing["id"]),
                fingerprint="fixture",
                result="{}",
            )
        )
    assert client.get("/api/calendar-ledger").json()["things"] == []
