#!/bin/bash
#
# 취소 이벤트 재처리와 Kafka 중단을 잰다. 수정 전 커밋과 지금 코드를 같은 조건에서 띄워
# 워밍업 1회(run-0) 뒤 본측정을 RUNS 회 돌린다.
#
#   scripts/bench/run-cancel-replay.sh <근거 폴더> [수정 전 커밋]
#
# 수정 전 커밋의 소스는 git archive 로 임시 폴더에 풀어서 빌드한다. 기본값 89e28b1 은
# 좌석 소유권 검사가 들어가기 직전 커밋이다.
set -euo pipefail

OUT="$1"
BEFORE_COMMIT="${2:-89e28b1}"
RUNS="${RUNS:-3}"
SEATS="${SEATS:-50}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose -p concert-bench -f docker-compose.yml -f compose.bench.yml)
BASE_URL="http://127.0.0.1:18080"

export POSTGRES_PASSWORD="bench-$(openssl rand -hex 8)"
export DB_PASSWORD="$POSTGRES_PASSWORD"
export JWT_SECRET="$(openssl rand -hex 32)"
export RESERVATION_STRATEGY=pessimistic

if [ -e "$OUT/environment.json" ]; then
    echo "[ERROR] 근거가 이미 있습니다. 새 폴더를 지정하세요: $OUT" >&2
    exit 1
fi
mkdir -p "$OUT"

BEFORE_SRC="$(mktemp -d)"
git archive "$BEFORE_COMMIT" | tar -x -C "$BEFORE_SRC"

cleanup() {
    docker unpause concert-bench-kafka >/dev/null 2>&1 || true
    "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap 'cleanup; rm -rf "$BEFORE_SRC"' EXIT

for variant in "before-$BEFORE_COMMIT" after; do
    if [ "$variant" = after ]; then export APP_BUILD_CONTEXT=.; else export APP_BUILD_CONTEXT="$BEFORE_SRC"; fi
    echo "=== [$variant] build context: $APP_BUILD_CONTEXT"
    cleanup
    "${COMPOSE[@]}" up -d --build --wait app >/dev/null
    for _ in $(seq 1 60); do
        curl -fsS "$BASE_URL/api/admin/load-test/summary?scheduleId=1" >/dev/null 2>&1 && break
        sleep 1
    done
    mkdir -p "$OUT/$variant"
    for run in $(seq 0 "$RUNS"); do
        echo "--- [$variant] run-$run"
        python3 -I scripts/bench/cancel-replay.py "$OUT/$variant/run-$run.json" "$SEATS" > "$OUT/$variant/run-$run.log" 2>&1 \
            || { echo "[ERROR] run-$run 실패"; tail -5 "$OUT/$variant/run-$run.log"; exit 1; }
    done
    if [ "$variant" = after ]; then
        python3 -I scripts/bench/record-environment.py "$OUT/environment.json" scripts/bench/cancel-replay.py "$RUNS" "SEATS=$SEATS BEFORE_COMMIT=$BEFORE_COMMIT"
    fi
done

python3 -I - "$OUT" <<'PY'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
result = {"evidence": root.name, "variants": {}}
for variant in sorted(p for p in root.iterdir() if p.is_dir()):
    runs = []
    for path in sorted(variant.glob("run-*.json")):
        n = int(path.stem.split("-")[1])
        if n == 0:
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        runs.append({"run": n, "oldCancelReplay": data["oldCancelReplay"], "kafkaOutage": data["kafkaOutage"]})
    result["variants"][variant.name] = {"runs": runs}
(root / "summary.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(result, ensure_ascii=False, indent=1)[:4000])
PY
echo "=== 완료: $OUT/summary.json"
