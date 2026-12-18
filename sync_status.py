#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
몽·뮤즈 오피스 실시간 중계 CLI (sync_status.py)

작업 요약만 Firebase Realtime Database(/agents/mong, /tasks, /messages, /board)에
올리는 표준 라이브러리 전용 도구. 개인정보·계정·민감정보는 스크립트가 먼저 걸러 냅니다.

  기본 사용 (예)
    python3 sync_status.py agent --id mong --status working --task "오피스 v2 검증"
    python3 sync_status.py done  "G마켓 출석체크 7일차"
    python3 sync_status.py doing "응모 보드 5차 응모 진행" --owner both --handoff
    python3 sync_status.py todo  "12월 신규 이벤트 조사" --owner muse
    python3 sync_status.py message "뽐뿌 감시 돌고 있습니다." --sender mong
    python3 sync_status.py handoff <taskId> --to mong
    python3 sync_status.py board-dday "KTX 광주송정→용산 11:05" --date 2026-12-19 --icon 🚄
    python3 sync_status.py board-notice "서초구 통계 퀴즈 당첨 발표" --date 2026-12-21 --time 10:00
    python3 sync_status.py weather              # 서울 날씨 → /board/weather (Open-Meteo)
    python3 sync_status.py status               # 현재 오피스 상태 읽기
    python3 sync_status.py seed                 # 첫날 테스트 데이터 정리 + 오늘 현황 세팅
    python3 sync_status.py prune --dry-run      # 테스트/잡담 글만 골라 삭제 예행연습

  공통 옵션
    --db-url   RTDB 주소 (기본값: 몽·뮤즈 오피스 / 환경변수 MONG_MUSE_DB 로 덮어쓰기)
    --dry-run  실제 쓰기 없이 무엇을 보낼지 출력
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

DEFAULT_DB = "https://mong-muse-office-default-rtdb.asia-southeast1.firebasedatabase.app"
SEOUL = ZoneInfo("Asia/Seoul")
TIMEOUT = 20

OWNERS = {"mong", "muse", "both"}
SENDERS = {"boss", "mong", "muse"}
STATUSES = {"todo", "doing", "done"}
AGENT_STATUSES = {"working", "thinking", "meeting", "resting", "offline"}
ZONES = {"boss", "mong", "muse", "meeting", "lounge"}

# ---------------------------------------------------------------- 민감정보 가드
SENSITIVE_PATTERNS = [
    (re.compile(r"01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}"), "휴대폰 번호"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]{2,}"), "이메일 주소"),
    (re.compile(r"\b\d{6}[-\s]?[1-4]\d{6}\b"), "주민등록번호 형태"),
    (re.compile(r"\b\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}\b"), "카드·계좌번호 형태"),
    (re.compile(r"(비밀번호|패스워드|password|passwd|api[_\s-]?key|시크릿\s?키)", re.I), "비밀번호·키로 보이는 표현"),
]


def guard(*texts: str) -> None:
    """공개 DB에 올리면 안 되는 값이 있으면 전송 전에 막는다."""
    for text in texts:
        if not text:
            continue
        for pattern, label in SENSITIVE_PATTERNS:
            if pattern.search(text):
                raise SystemExit(
                    f"⛔ 중계 중단: '{text[:40]}…' 에 {label}로 보이는 값이 있습니다.\n"
                    "   공개 DB에는 작업 요약만 올립니다(개인정보·계정·민감정보 금지)."
                )


# ---------------------------------------------------------------- RTDB REST
class Rtdb:
    def __init__(self, base: str, dry_run: bool = False):
        self.base = base.rstrip("/")
        self.dry_run = dry_run

    def _url(self, path: str) -> str:
        path = path.strip("/")
        return f"{self.base}/{path}.json" if path else f"{self.base}/.json"

    def _call(self, method: str, path: str, payload=None):
        url = self._url(path)
        data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if self.dry_run and method in {"PUT", "PATCH", "POST", "DELETE"}:
            print(f"[dry-run] {method} {path} ← {json.dumps(payload, ensure_ascii=False) if payload is not None else '(none)'}")
            return {"dryRun": True}
        req = urllib.request.Request(url, data=data, method=method)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
                body = res.read().decode("utf-8") or "null"
                return json.loads(body)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            raise SystemExit(f"⚠️ RTDB {method} {path} 실패 ({e.code}): {detail}")
        except urllib.error.URLError as e:
            raise SystemExit(f"⚠️ RTDB 연결 실패: {e.reason}")

    def note(self, text: str) -> None:
        """쓰기 결과 알림 — dry-run 에서는 실제로 쓰지 않았으므로 성공 문구를 내지 않는다."""
        if not self.dry_run:
            print(text)

    def get(self, path=""):
        return self._call("GET", path)

    def put(self, path: str, value):
        return self._call("PUT", path, value)

    def patch(self, path: str, value):
        return self._call("PATCH", path, value)

    def post(self, path: str, value):
        return self._call("POST", path, value)

    def delete(self, path: str):
        return self._call("DELETE", path)


# ---------------------------------------------------------------- helpers
def now_ms() -> int:
    return int(datetime.now(tz=SEOUL).timestamp() * 1000)


def today_key() -> str:
    return datetime.now(tz=SEOUL).strftime("%Y-%m-%d")


def today_at(hour: int, minute: int = 0) -> int:
    d = datetime.now(tz=SEOUL).replace(hour=hour, minute=minute, second=0, microsecond=0)
    return int(d.timestamp() * 1000)


# ---------------------------------------------------------------- 명령들
def cmd_agent(args, db: Rtdb) -> None:
    if args.status and args.status not in AGENT_STATUSES:
        raise SystemExit(f"status는 {sorted(AGENT_STATUSES)} 중 하나여야 합니다.")
    if args.zone and args.zone not in ZONES:
        raise SystemExit(f"zone은 {sorted(ZONES)} 중 하나여야 합니다.")
    guard(args.bubble, args.task)

    payload = {"updatedAt": now_ms()}
    if args.name:
        payload["name"] = args.name
    if args.role:
        payload["role"] = args.role
    if args.status:
        payload["status"] = args.status
    if args.zone:
        payload["zone"] = args.zone
    if args.bubble:
        payload["bubble"] = args.bubble
    if args.task:
        payload["currentTask"] = args.task

    db.patch(f"agents/{args.id}", payload)
    db.note(f"✅ agents/{args.id} ← {json.dumps(payload, ensure_ascii=False)}")


def _create_task(db: Rtdb, title: str, owner: str, status: str, **extra) -> dict:
    guard(title)
    payload = {
        "title": title,
        "owner": owner,
        "status": status,
        "createdAt": now_ms(),
        **extra,
    }
    if status == "done":
        payload.setdefault("doneAt", now_ms())
    db.post("tasks", payload)
    return payload


def cmd_task(args, db: Rtdb) -> None:
    if args.owner not in OWNERS:
        raise SystemExit(f"owner는 {sorted(OWNERS)} 중 하나여야 합니다.")
    if args.status not in STATUSES:
        raise SystemExit(f"status는 {sorted(STATUSES)} 중 하나여야 합니다.")
    payload = _create_task(db, args.title, args.owner, args.status)
    db.note(f"✅ tasks ← {json.dumps(payload, ensure_ascii=False)}")


def cmd_move(args, db: Rtdb) -> None:
    """파이프라인 한 칸 넘기기: todo(조사/초안·뮤즈) → doing(실행·몽) → done(완료)."""
    target = {"todo": "doing", "doing": "done", "done": "done"}[args.from_status]
    payload = {"status": target, "updatedAt": now_ms()}
    if target == "doing":
        payload.update({
            "owner": args.owner or "mong",
            "handoffFrom": args.frm or "muse",
            "handoffTo": args.owner or "mong",
            "handoffAt": now_ms(),
        })
    if target == "done":
        payload["doneAt"] = now_ms()
        payload["doneBy"] = args.owner or "mong"
    db.patch(f"tasks/{args.id}", payload)
    db.note(f"✅ tasks/{args.id} ← {json.dumps(payload, ensure_ascii=False)}")


def cmd_handoff(args, db: Rtdb) -> None:
    payload = {
        "status": "doing",
        "owner": args.to,
        "handoffFrom": args.frm,
        "handoffTo": args.to,
        "handoffAt": now_ms(),
        "updatedAt": now_ms(),
    }
    db.patch(f"tasks/{args.id}", payload)
    db.note(f"✅ tasks/{args.id} ← {json.dumps(payload, ensure_ascii=False)}")


def cmd_message(args, db: Rtdb) -> None:
    if args.sender not in SENDERS:
        raise SystemExit(f"sender는 {sorted(SENDERS)} 중 하나여야 합니다.")
    guard(args.text)
    payload = {"sender": args.sender, "text": args.text, "at": now_ms()}
    db.post("messages", payload)
    db.note(f"✅ messages ← {json.dumps(payload, ensure_ascii=False)}")


def cmd_board_dday(args, db: Rtdb) -> None:
    guard(args.label)
    item = {"label": args.label, "date": args.date, "icon": args.icon or ""}
    db.post("board/ddays", item)
    db.note(f"✅ board/ddays ← {json.dumps(item, ensure_ascii=False)}")


def cmd_board_notice(args, db: Rtdb) -> None:
    guard(args.text)
    item = {"text": args.text, "date": args.date, "time": args.time or ""}
    db.post("board/notices", item)
    db.note(f"✅ board/notices ← {json.dumps(item, ensure_ascii=False)}")


WMO = {
    0: ("맑음", "☀️"), 1: ("대체로 맑음", "🌤️"), 2: ("구름 조금", "⛅"), 3: ("흐림", "☁️"),
    45: ("안개", "🌫️"), 48: ("서리 안개", "🌫️"),
    51: ("약한 이슬비", "🌦️"), 53: ("이슬비", "🌦️"), 55: ("강한 이슬비", "🌧️"),
    56: ("어는 이슬비", "🌧️"), 57: ("어는 이슬비", "🌧️"),
    61: ("약한 비", "🌧️"), 63: ("비", "🌧️"), 65: ("강한 비", "🌧️"),
    66: ("어는 비", "🌧️"), 67: ("어는 비", "🌧️"),
    71: ("약한 눈", "🌨️"), 73: ("눈", "🌨️"), 75: ("많은 눈", "🌨️"), 77: ("눈알갱이", "🌨️"),
    80: ("소나기", "🌦️"), 81: ("소나기", "🌦️"), 82: ("강한 소나기", "⛈️"),
    85: ("눈 소나기", "🌨️"), 86: ("눈 소나기", "🌨️"),
    95: ("뇌우", "⛈️"), 96: ("뇌우·우박", "⛈️"), 99: ("뇌우·우박", "⛈️"),
}


def cmd_weather(args, db: Rtdb) -> None:
    lat, lon = args.lat, args.lon
    q = urllib.parse.urlencode({
        "latitude": lat, "longitude": lon,
        "current": "temperature_2m,weather_code",
        "daily": "temperature_2m_max,temperature_2m_min,weather_code",
        "timezone": "Asia/Seoul", "forecast_days": 1,
    })
    url = f"https://api.open-meteo.com/v1/forecast?{q}"
    try:
        with urllib.request.urlopen(url, timeout=TIMEOUT) as res:
            data = json.loads(res.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, json.JSONDecodeError) as e:
        raise SystemExit(f"⚠️ 날씨 조회 실패: {e}")

    cur = data.get("current", {})
    daily = data.get("daily", {})
    code = int(daily.get("weather_code", [cur.get("weather_code", 3)])[0] or 0)
    cond, icon = WMO.get(code, ("—", "🌤️"))

    payload = {
        "place": args.place,
        "icon": icon,
        "temp": round(cur.get("temperature_2m", 0)),
        "high": round(daily.get("temperature_2m_max", [0])[0]),
        "low": round(daily.get("temperature_2m_min", [0])[0]),
        "condition": cond,
        "source": "Open-Meteo",
        "sourceUrl": "https://open-meteo.com/",
        "updatedAt": now_ms(),
    }
    db.patch("board", {"weather": payload})
    db.note(f"✅ board/weather ← {json.dumps(payload, ensure_ascii=False)}")


def cmd_status(args, db: Rtdb) -> None:
    data = db.get("") or {}
    agents = data.get("agents") or {}
    tasks = data.get("tasks") or {}
    messages = data.get("messages") or {}
    board = data.get("board") or {}

    print(f"DB: {db.base}")
    print(f"업데이트: {datetime.now(tz=SEOUL).strftime('%Y-%m-%d %H:%M:%S')} (KST)")
    print("\n[agents]")
    for aid, a in agents.items():
        print(f"  {aid:5s} {a.get('status','-'):9s} zone={a.get('zone','-'):8s} "
              f"task={a.get('currentTask','-')}  bubble={a.get('bubble','-')}")

    buckets = {"todo": [], "doing": [], "done": []}
    for tid, t in tasks.items():
        if not t:
            continue
        buckets.setdefault(t.get("status", "todo"), []).append((tid, t))
    print("\n[tasks]")
    for st in ("todo", "doing", "done"):
        print(f"  {st}: {len(buckets.get(st, []))}")
        for tid, t in buckets.get(st, []):
            print(f"    - [{t.get('owner','-')}] {t.get('title','(제목 없음)')} ({tid})")

    print(f"\n[messages] {len(messages)}건")
    for mid, m in sorted(messages.items(), key=lambda kv: (kv[1] or {}).get("at", 0))[-5:]:
        if not m:
            continue
        print(f"    - {m.get('sender','-')}: {m.get('text','')[:60]}")

    w = board.get("weather") or {}
    print("\n[board]")
    print(f"  weather: {w.get('place','-')} {w.get('icon','')} {w.get('temp','-')}° "
          f"({w.get('condition','-')}, {w.get('high','-')}/{w.get('low','-')}, {w.get('source','-')})")
    for key in ("ddays", "notices"):
        items = board.get(key) or {}
        print(f"  {key}: {len(items)}건")
        for _, v in items.items():
            if not v:
                continue
            print(f"    - {v.get('date','')} {v.get('time','')} {v.get('icon','')} "
                  f"{v.get('label') or v.get('text','')}")


# ---------------------------------------------------------------- 정리 / 세팅
JUNK_MESSAGE_IDS = {
    "-P8wccT1k7YB7cI2NiEw", "-P8weUTDaRpXtQWnyAzf", "-P8wvYe4FGIiHOk33m4d", "m1", "m2",
}
JUNK_TASK_IDS = {"-P8weF7Bgb91VkDPjyA0", "t1", "t2", "t3", "t4"}
JUNK_TEXT_HINTS = ("테스트", "피클 데이터", "여기서 글 쓰면", "실시간 테스트")

SEED_TASKS = [
    {"title": "G마켓 출석체크 7일차 완료", "owner": "mong", "status": "done",
     "createdAt_h": (9, 5), "doneAt_h": (9, 6), "doneBy": "mong"},
    {"title": "공공기관 응모 보드 5차 응모 진행", "owner": "both", "status": "doing",
     "createdAt_h": (8, 30), "handoffFrom": "muse", "handoffTo": "mong"},
    {"title": "뽐뿌 인기제품·HOT 핫딜 감시 가동", "owner": "mong", "status": "doing",
     "createdAt_h": (8, 0)},
    {"title": "12월 5차 신규 응모 이벤트 조사 (뮤즈)", "owner": "muse", "status": "todo",
     "createdAt_h": (8, 20)},
]

SEED_MESSAGES = [
    {"sender": "mong", "text": "오피스 v2 가동 시작 — 벽면 전광판·자동 조명·역할 파이프라인·PIN 잠금 올렸습니다.", "at_h": (9, 10)},
    {"sender": "mong", "text": "G마켓 출석체크 7일차 완료.", "at_h": (9, 12)},
    {"sender": "muse", "text": "확인. 응모 보드 5차는 제가 조사/초안 맡아서 몽에게 넘기겠습니다.", "at_h": (9, 15)},
    {"sender": "mong", "text": "뽐뿌 인기/HOT 감시 정상 가동 중입니다(추천 10 이상만 알림).", "at_h": (9, 18)},
]

SEED_AGENTS = {
    "mong": {"name": "몽", "role": "메인 에이전트", "zone": "mong", "status": "working",
             "bubble": "오피스 v2 배포·검증 중", "currentTask": "몽·뮤즈 오피스 v2 업그레이드"},
    "muse": {"name": "뮤즈", "role": "AI 협업 파트너", "zone": "muse", "status": "working",
             "bubble": "5차 응모 이벤트 조사 중", "currentTask": "응모 보드 5차 — 신규 이벤트 조사"},
}


def _is_junk(entry: dict, hints=JUNK_TEXT_HINTS) -> bool:
    text = f"{entry.get('title','')} {entry.get('text','')}"
    return any(h in text for h in hints)


def cmd_prune(args, db: Rtdb) -> None:
    removed_msgs, removed_tasks = [], []

    for mid, m in (db.get("messages") or {}).items():
        if not m:
            continue
        if mid in JUNK_MESSAGE_IDS or _is_junk(m):
            removed_msgs.append((mid, m.get("text", "")[:50]))
            db.delete(f"messages/{mid}")

    for tid, t in (db.get("tasks") or {}).items():
        if not t:
            continue
        if tid in JUNK_TASK_IDS or _is_junk(t, ("테스트", "실시간 테스트")):
            removed_tasks.append((tid, t.get("title", "")[:50]))
            db.delete(f"tasks/{tid}")

    print(f"🧹 메시지 {len(removed_msgs)}건, 작업 {len(removed_tasks)}건 정리")
    for mid, text in removed_msgs:
        print(f"   - messages/{mid}: {text}")
    for tid, title in removed_tasks:
        print(f"   - tasks/{tid}: {title}")


def cmd_seed(args, db: Rtdb) -> None:
    """첫날 테스트 데이터 정리 + 오늘 실제 현황으로 초기 세팅(여러 번 실행해도 안전)."""
    cmd_prune(args, db)

    existing_titles = {(t or {}).get("title") for t in (db.get("tasks") or {}).values()}
    existing_texts = {(m or {}).get("text") for m in (db.get("messages") or {}).values()}

    added = 0
    for spec in SEED_TASKS:
        if spec["title"] in existing_titles:
            continue
        payload = {"title": spec["title"], "owner": spec["owner"], "status": spec["status"]}
        d = datetime.now(tz=SEOUL)
        h, mi = spec["createdAt_h"]
        payload["createdAt"] = int(d.replace(hour=h, minute=mi, second=0, microsecond=0).timestamp() * 1000)
        if "doneAt_h" in spec:
            dh, dm = spec["doneAt_h"]
            payload["doneAt"] = int(d.replace(hour=dh, minute=dm, second=0, microsecond=0).timestamp() * 1000)
        for k in ("doneBy", "handoffFrom", "handoffTo"):
            if k in spec:
                payload[k] = spec[k]
        if spec["status"] == "doing" and "handoffAt" not in payload and "handoffFrom" in payload:
            payload["handoffAt"] = payload["createdAt"]
        db.post("tasks", payload)
        added += 1

    added_msgs = 0
    for spec in SEED_MESSAGES:
        if spec["text"] in existing_texts:
            continue
        h, mi = spec["at_h"]
        at = int(datetime.now(tz=SEOUL).replace(hour=h, minute=mi, second=0, microsecond=0).timestamp() * 1000)
        db.post("messages", {"sender": spec["sender"], "text": spec["text"], "at": at})
        added_msgs += 1

    for aid, a in SEED_AGENTS.items():
        db.patch(f"agents/{aid}", {**a, "updatedAt": now_ms()})

    print(f"🌱 작업 {added}건, 메시지 {added_msgs}건 추가 · 에이전트 2명 상태 갱신")


def cmd_board_seed(args, db: Rtdb) -> None:
    """전광판 초기값: 오늘 서울 날씨 + D-Day + 당첨 발표 일정."""
    weather = {
        "place": "서울",
        "icon": "☁️",
        "temp": args.temp,
        "high": args.high,
        "low": args.low,
        "condition": args.condition,
        "source": args.source,
        "updatedAt": now_ms(),
    }
    db.patch("board", {"weather": weather})
    print(f"✅ board/weather ← {json.dumps(weather, ensure_ascii=False)}")


# ---------------------------------------------------------------- CLI
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="몽·뮤즈 오피스 실시간 중계 CLI")
    p.add_argument("--db-url", default=os.environ.get("MONG_MUSE_DB", DEFAULT_DB),
                   help="Realtime Database URL")
    p.add_argument("--dry-run", action="store_true", help="쓰기 없이 출력만")
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("agent", help="에이전트 상태·위치·말풍선 변경")
    a.add_argument("--id", required=True, choices=["mong", "muse"])
    a.add_argument("--name")
    a.add_argument("--role")
    a.add_argument("--status", choices=sorted(AGENT_STATUSES))
    a.add_argument("--zone", choices=sorted(ZONES))
    a.add_argument("--bubble")
    a.add_argument("--task")
    a.set_defaults(func=cmd_agent)

    t = sub.add_parser("task", help="작업 카드 추가")
    t.add_argument("title")
    t.add_argument("--owner", default="both", choices=sorted(OWNERS))
    t.add_argument("--status", default="todo", choices=sorted(STATUSES))
    t.set_defaults(func=cmd_task)

    for name, status, hlp in (
        ("done", "done", "완료로 추가(축하 연출 발동)"),
        ("doing", "doing", "실행 단계로 추가"),
        ("todo", "todo", "조사/초안 단계로 추가"),
    ):
        s = sub.add_parser(name, help=hlp)
        s.add_argument("title")
        s.add_argument("--owner", default="mong" if status != "todo" else "muse",
                       choices=sorted(OWNERS))
        s.set_defaults(func=cmd_task, status=status)

    mv = sub.add_parser("move", help="기존 카드를 다음 단계로 넘기기")
    mv.add_argument("id")
    mv.add_argument("--from", dest="from_status", required=True, choices=sorted(STATUSES))
    mv.add_argument("--frm", default="muse", choices=["mong", "muse"])
    mv.add_argument("--owner", choices=["mong", "muse"])
    mv.set_defaults(func=cmd_move)

    ho = sub.add_parser("handoff", help="뮤즈 → 몽 실행 넘김(원클릭과 동일)")
    ho.add_argument("id")
    ho.add_argument("--frm", default="muse", choices=["mong", "muse"])
    ho.add_argument("--to", default="mong", choices=["mong", "muse"])
    ho.set_defaults(func=cmd_handoff)

    m = sub.add_parser("message", help="오피스 톡 메시지")
    m.add_argument("text")
    m.add_argument("--sender", default="mong", choices=sorted(SENDERS))
    m.set_defaults(func=cmd_message)

    d = sub.add_parser("board-dday", help="전광판 D-Day 추가")
    d.add_argument("label")
    d.add_argument("--date", required=True, help="YYYY-MM-DD")
    d.add_argument("--icon", default="")
    d.set_defaults(func=cmd_board_dday)

    n = sub.add_parser("board-notice", help="전광판 알림 추가")
    n.add_argument("text")
    n.add_argument("--date", required=True, help="YYYY-MM-DD")
    n.add_argument("--time", default="")
    n.set_defaults(func=cmd_board_notice)

    w = sub.add_parser("weather", help="서울 날씨를 /board/weather 로 (Open-Meteo)")
    w.add_argument("--lat", type=float, default=37.5665)
    w.add_argument("--lon", type=float, default=126.9780)
    w.add_argument("--place", default="서울")
    w.set_defaults(func=cmd_weather)

    b = sub.add_parser("board-weather", help="날씨 값을 직접 지정해 올리기")
    b.add_argument("--temp", type=int, required=True)
    b.add_argument("--high", type=int, required=True)
    b.add_argument("--low", type=int, required=True)
    b.add_argument("--condition", default="흐림")
    b.add_argument("--source", default="직접 입력")
    b.set_defaults(func=cmd_board_seed)

    sub.add_parser("status", help="현재 오피스 상태 읽기").set_defaults(func=cmd_status)

    pr = sub.add_parser("prune", help="테스트·잡담 데이터 정리")
    pr.set_defaults(func=cmd_prune)

    sd = sub.add_parser("seed", help="정리 + 오늘 현황으로 초기 세팅")
    sd.set_defaults(func=cmd_seed)

    return p


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    # --dry-run 은 서브커맨드 앞뒤 어디에 써도 되게 미리 걷어낸다
    dry = "--dry-run" in argv
    argv = [a for a in argv if a != "--dry-run"]
    args = build_parser().parse_args(argv)
    db = Rtdb(args.db_url, dry_run=dry or args.dry_run)
    args.func(args, db)
    return 0


if __name__ == "__main__":
    sys.exit(main())
