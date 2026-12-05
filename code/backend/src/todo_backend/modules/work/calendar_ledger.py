"""Account-scoped read-only calendar ledger aggregation."""

import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.engine import Engine, RowMapping

from todo_backend.modules.work.attention import attention
from todo_backend.modules.work.daily_follow_up import followups
from todo_backend.modules.work.daily_review import beijing_now
from todo_backend.modules.work.plan_history import baselines, changes
from todo_backend.modules.work.repository import deletions, items
from todo_backend.modules.work.service import WorkError

BEIJING = timezone(timedelta(hours=8))
OPEN_STATUSES = ("notStarted", "working")


def _parse_day(value: str) -> date | None:
    """Parse the YYYY-MM-DD prefix of a stored date string, or return None."""
    text = value.strip()[:10]
    if len(text) != 10:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def _to_beijing_day_time(timestamp: str) -> tuple[str, str]:
    """Convert an ISO timestamp to UTC+8 (YYYY-MM-DD, HH:MM)."""
    try:
        dt = datetime.fromisoformat(timestamp)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=BEIJING)
        local = dt.astimezone(BEIJING)
        return local.date().isoformat(), local.strftime("%H:%M")
    except ValueError:
        return timestamp[:10], timestamp[11:16]


def _compute_metrics(
    status: str,
    plan_end: str,
    baseline: RowMapping | None,
    item_changes: list[RowMapping],
    today_date: date,
) -> tuple[str, dict[str, object]]:
    """Compute delay_days, change_count, and overdue_days for a single work item."""
    baseline_end = ""
    if baseline is not None and bool(baseline["scheduled"]) and str(baseline["end"]):
        baseline_end = str(baseline["end"])[:10]
    plan_end_date = _parse_day(plan_end)
    base_end_date = _parse_day(baseline_end)
    delay_days: int | None = None
    if plan_end_date is not None and base_end_date is not None:
        delay_days = max(0, (plan_end_date - base_end_date).days)
    change_count = 0
    for row in item_changes:
        old_end = str(row["old_end"])[:10]
        new_end = str(row["new_end"])[:10]
        if old_end and new_end and new_end > old_end:
            change_count += 1
    overdue_days = 0
    if status in OPEN_STATUSES and plan_end_date is not None and plan_end_date < today_date:
        overdue_days = (today_date - plan_end_date).days
    has_delay = (delay_days or 0) > 0 or overdue_days > 0
    return baseline_end, {
        "delay_days": delay_days,
        "change_count": change_count,
        "overdue_days": overdue_days,
        "has_delay": has_delay,
    }


def _serialize_changes(rows: list[RowMapping], target_month: str) -> list[dict[str, object]]:
    """Keep plan changes whose UTC+8 date falls in the requested month."""
    result: list[dict[str, object]] = []
    for row in rows:
        day, time_text = _to_beijing_day_time(str(row["changed_at"]))
        if not day.startswith(target_month):
            continue
        result.append(
            {
                "id": str(row["id"]),
                "day": day,
                "time": time_text,
                "old_start": str(row["old_start"])[:10],
                "old_end": str(row["old_end"])[:10],
                "new_start": str(row["new_start"])[:10],
                "new_end": str(row["new_end"])[:10],
                "reason": str(row["reason"]),
                "changed_at": str(row["changed_at"]),
            }
        )
    return result


def _month_grid(year: int, month: int) -> tuple[str, str, list[dict[str, object]]]:
    """Generate prev/next month labels and the Monday-first calendar grid via stdlib calendar."""
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    cal = calendar.Calendar(firstweekday=calendar.MONDAY)
    days: list[dict[str, object]] = [
        {"day": cell.isoformat(), "in_month": cell.month == month}
        for week in cal.monthdatescalendar(year, month)
        for cell in week
    ]
    return f"{prev_year:04d}-{prev_month:02d}", f"{next_year:04d}-{next_month:02d}", days


def read_ledger(engine: Engine, account: str, month: str | None = None) -> dict[str, object]:
    """Read one month's calendar ledger for the authenticated account."""
    today_date = beijing_now().date()
    today = today_date.isoformat()
    target_month = (month or "").strip() or today[:7]
    try:
        parsed_month = datetime.strptime(target_month, "%Y-%m")
    except ValueError as exc:
        raise WorkError(422, "月份格式无效，应为 YYYY-MM") from exc
    if parsed_month.strftime("%Y-%m") != target_month:
        raise WorkError(422, "月份格式无效，应为 YYYY-MM")

    with engine.connect() as conn, conn.begin():
        if engine.dialect.name == "sqlite":
            conn.exec_driver_sql("BEGIN")
        visible = select(items.c.id).where(
            items.c.account == account, items.c.id.not_in(select(deletions.c.item_id))
        )
        all_rows = list(conn.execute(select(items).where(items.c.id.in_(visible))).mappings())
        by_id = {str(row["id"]): row for row in all_rows}

        valid_things: list[tuple[RowMapping, str]] = []
        for row in all_rows:
            if row["type"] != "thing":
                continue
            module = by_id.get(str(row["parent"] or ""))
            if module is None or module["type"] != "module":
                continue
            goal = by_id.get(str(module["parent"] or ""))
            if goal is None or goal["type"] != "goal":
                continue
            path_text = f"{goal['name']} / {module['name']} / {row['name']}"
            valid_things.append((row, path_text))

        thing_ids = {str(row["id"]) for row, _ in valid_things}
        events_by_thing: dict[str, list[RowMapping]] = defaultdict(list)
        event_ids: set[str] = set()
        for row in all_rows:
            if row["type"] == "event" and str(row["parent"] or "") in thing_ids:
                events_by_thing[str(row["parent"])].append(row)
                event_ids.add(str(row["id"]))

        scoped_ids = thing_ids | event_ids
        focus_map: dict[str, bool] = {}
        baseline_map: dict[str, RowMapping] = {}
        changes_by_item: dict[str, list[RowMapping]] = defaultdict(list)
        followups_by_event: dict[str, list[RowMapping]] = defaultdict(list)

        if thing_ids:
            for att_row in conn.execute(
                select(attention).where(attention.c.item_id.in_(thing_ids))
            ).mappings():
                focus_map[str(att_row["item_id"])] = bool(att_row["enabled"])

        if scoped_ids:
            for base_row in conn.execute(
                select(baselines).where(
                    baselines.c.account == account, baselines.c.item_id.in_(scoped_ids)
                )
            ).mappings():
                baseline_map[str(base_row["item_id"])] = base_row

            for chg_row in conn.execute(
                select(changes)
                .where(changes.c.account == account, changes.c.item_id.in_(scoped_ids))
                .order_by(changes.c.changed_at.asc(), changes.c.id.asc())
            ).mappings():
                changes_by_item[str(chg_row["item_id"])].append(chg_row)

        if event_ids:
            for fu_row in conn.execute(
                select(followups)
                .where(followups.c.account == account, followups.c.item_id.in_(event_ids))
                .order_by(followups.c.day.asc(), followups.c.created_at.asc(), followups.c.id.asc())
            ).mappings():
                followups_by_event[str(fu_row["item_id"])].append(fu_row)

        result_things: list[dict[str, object]] = []
        for thing_row, path_text in sorted(
            valid_things, key=lambda pair: (str(pair[0]["name"]), str(pair[0]["id"]))
        ):
            tid = str(thing_row["id"])
            baseline_end, thing_metrics = _compute_metrics(
                str(thing_row["status"]),
                str(thing_row["planEnd"]),
                baseline_map.get(tid),
                changes_by_item.get(tid, []),
                today_date,
            )
            month_followup_count = 0
            last_followup_day = ""
            serialized_events: list[dict[str, object]] = []
            for ev_row in sorted(
                events_by_thing.get(tid, []),
                key=lambda r: (str(r["planEnd"] or "9999"), str(r["name"]), str(r["id"])),
            ):
                eid = str(ev_row["id"])
                ev_base_end, ev_metrics = _compute_metrics(
                    str(ev_row["status"]),
                    str(ev_row["planEnd"]),
                    baseline_map.get(eid),
                    changes_by_item.get(eid, []),
                    today_date,
                )
                ev_month_followups: list[dict[str, object]] = []
                for fu in followups_by_event.get(eid, []):
                    fu_day = str(fu["day"])[:10]
                    if fu_day <= today and fu_day > last_followup_day:
                        last_followup_day = fu_day
                    if fu_day.startswith(target_month):
                        month_followup_count += 1
                        _, fu_time = _to_beijing_day_time(str(fu["created_at"]))
                        ev_month_followups.append(
                            {
                                "id": str(fu["id"]),
                                "day": fu_day,
                                "time": fu_time,
                                "created_at": str(fu["created_at"]),
                                "content": str(fu["content"]),
                            }
                        )
                serialized_events.append(
                    {
                        "id": eid,
                        "name": str(ev_row["name"]),
                        "owner": str(ev_row["owner"]),
                        "status": str(ev_row["status"]),
                        "planStart": str(ev_row["planStart"])[:10],
                        "planEnd": str(ev_row["planEnd"])[:10],
                        "baseline_end": ev_base_end,
                        "metrics": ev_metrics,
                        "followups": ev_month_followups,
                        "changes": _serialize_changes(changes_by_item.get(eid, []), target_month),
                    }
                )
            result_things.append(
                {
                    "id": tid,
                    "name": str(thing_row["name"]),
                    "owner": str(thing_row["owner"]),
                    "status": str(thing_row["status"]),
                    "planStart": str(thing_row["planStart"])[:10],
                    "planEnd": str(thing_row["planEnd"])[:10],
                    "baseline_end": baseline_end,
                    "focus": focus_map.get(tid, False),
                    "path": path_text,
                    "metrics": thing_metrics,
                    "month_followup_count": month_followup_count,
                    "last_followup_day": last_followup_day,
                    "changes": _serialize_changes(changes_by_item.get(tid, []), target_month),
                    "events": serialized_events,
                }
            )

        prev_month, next_month, days = _month_grid(parsed_month.year, parsed_month.month)
        return {
            "today": today,
            "month": target_month,
            "prev_month": prev_month,
            "next_month": next_month,
            "days": days,
            "things": result_things,
        }
