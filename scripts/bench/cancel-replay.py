"""취소 이벤트가 다시 처리될 때 좌석이 어떻게 되는지 잰다. 떠 있는 측정 스택을 대상으로 돈다.

  python3 scripts/bench/cancel-replay.py <결과 파일.json> [좌석 수]

1부. 옛 취소 이벤트 재처리
  A 가 좌석을 잡았다가 취소한다 -> 좌석이 풀린다 -> B 가 같은 좌석을 잡는다
  -> A 의 취소 이벤트를 Kafka 에 한 번 더 넣는다 (at-least-once 전달에서 생기는 중복)
  -> B 가 잡은 좌석이 풀렸는지, 세 번째 사용자 C 가 그 좌석을 또 잡을 수 있는지 센다.

2부. Kafka 가 멈춘 동안의 취소
  좌석을 잡은 뒤 Kafka 컨테이너를 멈추고 취소한다 -> Kafka 를 다시 돌린다
  -> 취소한 좌석이 모두 풀릴 때까지 걸린 시간과 Outbox 이벤트 상태를 센다.
"""
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from typing import Any

OUT = sys.argv[1]
N = int(sys.argv[2]) if len(sys.argv) > 2 else 50
BASE = "http://127.0.0.1:18080"
SCHEDULE = 1
PASSWORD = "password123"
KAFKA_PAUSE_SECONDS = 20


def call(method, path, body=None, token=None, headers=None) -> tuple[int, Any]:
    req = urllib.request.Request(BASE + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, raw.decode(errors="replace")


def sh(*cmd, stdin=None):
    return subprocess.run(cmd, input=stdin, capture_output=True, text=True, check=True).stdout.strip()


def summary():
    return call("GET", f"/api/admin/load-test/summary?scheduleId={SCHEDULE}")[1]


def psql(query):
    return sh("docker", "exec", "concert-bench-postgres", "psql", "-U", "concert",
              "-d", "concert_booking", "-At", "-c", query)


def login(i):
    status, body = call("POST", "/api/auth/login",
                        {"email": f"loadtest-user-{i}@k6.local", "password": PASSWORD})
    assert status == 200, (status, body)
    return {"token": body["token"], "userId": body["userId"]}


def queue_token(user):
    status, _ = call("POST", "/api/queue/enter", {"scheduleId": SCHEDULE}, user["token"])
    assert status == 201, status
    status, body = call("GET", f"/api/queue/token?scheduleId={SCHEDULE}", token=user["token"])
    assert status == 200, (status, body)
    return body["token"]


def reserve(user, seat_id, tag):
    return call("POST", "/api/reservations",
                {"scheduleId": SCHEDULE, "seatIds": [seat_id], "queueToken": queue_token(user)},
                user["token"], {"Idempotency-Key": f"{tag}-{user['userId']}-{seat_id}-{time.time_ns()}"})


def wait_until(predicate, timeout, what):
    start = time.time()
    while time.time() - start < timeout:
        if predicate():
            return round(time.time() - start, 1)
        time.sleep(0.5)
    raise TimeoutError(what)


def publish_cancelled(events):
    """옛 취소 이벤트를 원래와 같은 형식(형식 헤더 포함)으로 다시 넣는다."""
    lines = "".join(
        f"__TypeId__:com.concert.booking.event.ReservationCancelledEvent\t{e['reservationId']}\t"
        f"{json.dumps(e, separators=(',', ':'))}\n" for e in events)
    sh("docker", "exec", "-i", "concert-bench-kafka", "kafka-console-producer",
       "--bootstrap-server", "localhost:9092", "--topic", "reservation.cancelled",
       "--property", "parse.headers=true", "--property", "parse.key=true",
       "--property", "headers.delimiter=\t", "--property", "key.separator=\t", stdin=lines)


def consumer_lag_zero():
    out = sh("docker", "exec", "concert-bench-kafka", "kafka-consumer-groups",
             "--bootstrap-server", "localhost:9092", "--describe", "--group", "seat-release")
    lags = [line.split()[5] for line in out.splitlines()
            if line.startswith("seat-release") and "reservation.cancelled" in line]
    return bool(lags) and all(lag == "0" for lag in lags)


# ---------- 준비 ----------
status, fixture = call("POST", f"/api/admin/load-test/reset?scheduleId={SCHEDULE}&userCount={4 * N}")
assert status == 200, (status, fixture)
total = summary()["totalSeats"]
users = [login(i) for i in range(4 * N)]
A, B, C, D = users[:N], users[N:2 * N], users[2 * N:3 * N], users[3 * N:]
status, seats = call("GET", f"/api/concerts/{fixture['concertId']}/schedules/{SCHEDULE}/seats", token=A[0]["token"])
available = [s for s in seats if s["status"] == "AVAILABLE"]
seat_ids = [s["id"] for s in available[:N]]
other_ids = [s["id"] for s in available[N:2 * N]]
price = {s["id"]: s["price"] for s in available}

# ---------- 1부 ----------
first = [reserve(A[i], seat_ids[i], "first") for i in range(N)]
assert all(s == 201 for s, _ in first), [s for s, _ in first]
old_events = [{"reservationId": body["id"], "userId": A[i]["userId"], "scheduleId": SCHEDULE,
               "seatIds": [seat_ids[i]], "totalAmount": price[seat_ids[i]], "reason": "USER_CANCELLED"}
              for i, (_, body) in enumerate(first)]
for i, (_, body) in enumerate(first):
    status, _ = call("DELETE", f"/api/reservations/{body['id']}", token=A[i]["token"])
    assert status in (200, 204), status
release_seconds = wait_until(lambda: summary()["availableSeatCount"] == total, 120, "첫 취소의 좌석 반환")

second = [reserve(B[i], seat_ids[i], "second") for i in range(N)]
assert all(s == 201 for s, _ in second), [s for s, _ in second]
held_before_replay = summary()["heldSeatCount"]

publish_cancelled(old_events)
wait_until(consumer_lag_zero, 60, "다시 넣은 이벤트의 소비")
time.sleep(2)
held_after_replay = summary()["heldSeatCount"]

third = [reserve(C[i], seat_ids[i], "third")[0] for i in range(N)]
double_held = int(psql(
    "select count(*) from (select rs.seat_id from reservation_seats rs join reservations r "
    "on r.id = rs.reservation_id where r.schedule_id = 1 and r.status in ('PENDING','CONFIRMED') "
    "group by rs.seat_id having count(*) > 1) t"))

part1 = {
    "seats": N,
    "replayedOldCancelEvents": N,
    "firstCancelReleaseSeconds": release_seconds,
    "heldBySecondBuyerBeforeReplay": held_before_replay,
    "heldBySecondBuyerAfterReplay": held_after_replay,
    "seatsWronglyReleasedByReplay": held_before_replay - held_after_replay,
    "thirdBuyerReservationsAccepted": sum(1 for s in third if s == 201),
    "seatsWithTwoLiveReservations": double_held,
}

# ---------- 2부 ----------
before_outbox = int(psql("select count(*) from outbox_events where topic = 'reservation.cancelled'"))
fourth = [reserve(D[i], other_ids[i], "fourth") for i in range(N)]
assert all(s == 201 for s, _ in fourth), [s for s, _ in fourth]
available_before_cancel = summary()["availableSeatCount"]

sh("docker", "pause", "concert-bench-kafka")
paused_at = time.time()
try:
    cancel_statuses = [call("DELETE", f"/api/reservations/{body['id']}", token=D[i]["token"])[0]
                       for i, (_, body) in enumerate(fourth)]
    time.sleep(max(0, KAFKA_PAUSE_SECONDS - (time.time() - paused_at)))
    released_while_paused = summary()["availableSeatCount"] - available_before_cancel
finally:
    sh("docker", "unpause", "concert-bench-kafka")
resumed_at = time.time()
recover_seconds = wait_until(
    lambda: summary()["availableSeatCount"] == available_before_cancel + N, 300, "Kafka 재개 뒤 좌석 반환")
rows = psql("select status, count(*), coalesce(max(retry_count), 0) from outbox_events "
            f"where topic = 'reservation.cancelled' and id > (select coalesce(max(id), 0) from "
            f"(select id from outbox_events where topic = 'reservation.cancelled' order by id limit {before_outbox}) t) "
            "group by status")
outbox = {r.split("|")[0]: {"count": int(r.split("|")[1]), "maxRetryCount": int(r.split("|")[2])}
          for r in rows.splitlines() if r}

part2 = {
    "cancellations": N,
    "kafkaPausedSeconds": round(resumed_at - paused_at, 1),
    "cancelRequestsAccepted": sum(1 for s in cancel_statuses if s in (200, 204)),
    "seatsReleasedWhilePaused": released_while_paused,
    "seatsReleasedAfterResume": summary()["availableSeatCount"] - available_before_cancel,
    "secondsFromResumeToAllReleased": recover_seconds,
    "outboxEventsByStatus": outbox,
}

result = {"oldCancelReplay": part1, "kafkaOutage": part2, "final": summary()}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print(json.dumps(result, ensure_ascii=False, indent=1))
