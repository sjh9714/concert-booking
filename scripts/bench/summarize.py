"""근거 폴더의 원본(run-N.summary.json, run-N.final.json)을 읽어 summary.json 을 만든다.

run-0 은 워밍업이라 뺀다. README 의 수치는 이 파일만 인용한다.
"""
import json
import pathlib
import statistics
import sys

root = pathlib.Path(sys.argv[1])
COUNTERS = ("reservation_success", "reservation_fail", "reservation_unexpected",
            "first_ok", "retry_ok", "retry_rejected", "retry_same_result",
            "duplicate_reservation_response",
            "duplicate_payment_response", "idempotency_conflict_count", "request_fail")
TRENDS = ("reserve_duration", "http_req_duration")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


result = {"evidence": root.name, "variants": {}}
for variant in sorted(p for p in root.iterdir() if p.is_dir()):
    runs = []
    for summary_path in sorted(variant.glob("run-*.summary.json")):
        n = int(summary_path.name.split(".")[0].split("-")[1])
        if n == 0:
            continue
        metrics = load(summary_path)["metrics"]
        final = load(variant / f"run-{n}.final.json")
        run: dict = {"run": n, "k6Exit": int((variant / f"run-{n}.exit").read_text().strip())}
        for c in COUNTERS:
            if c in metrics:
                run[c] = metrics[c]["count"]
        for t in TRENDS:
            if t in metrics:
                run[t] = {k: round(metrics[t][k], 2) for k in ("med", "p(90)", "p(95)", "max")
                          if k in metrics[t]}
        run["final"] = {k: final[k] for k in (
            "totalSeats", "availableSeatCount", "heldSeatCount", "scheduleAvailableSeats",
            "redisStock", "reservationCount", "paymentCount",
            "duplicateSeatReservationCount", "duplicatePaymentCount")}
        runs.append(run)
    agg = {"runs": runs}
    for t in TRENDS:
        vals = [r[t]["p(95)"] for r in runs if t in r and "p(95)" in r[t]]
        if vals:
            agg[f"{t}_p95_median_ms"] = round(statistics.median(vals), 2)
            agg[f"{t}_p95_range_ms"] = [min(vals), max(vals)]
    result["variants"][variant.name] = agg

(root / "summary.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(result, ensure_ascii=False, indent=1)[:3000])
