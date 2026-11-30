#!/bin/bash
#
# 이야기 하나를 측정한다. 변형(락 방식 등)마다 스택을 새로 띄우고
# 워밍업 1회(run-0) 뒤 본측정을 RUNS 회 돌려 원본을 근거 폴더에 남긴다.
#
#   scripts/bench/run-story.sh <근거 폴더> <k6 시나리오> <변형> [변형...]
#
# 예
#   scripts/bench/run-story.sh docs/evidence/2026-11-30-hot-seat k6/scenario-a.js pessimistic optimistic distributed
#
# 환경 변수
#   RUNS       본측정 횟수 (기본 3)
#   K6_ENV     k6 에 넘길 추가 -e 인자 (예: "-e VUS=100")
#   STRATEGY_FOR_<변형>  변형 이름과 RESERVATION_STRATEGY 값이 다를 때 지정
#   DEFAULT_STRATEGY     변형이 락 방식이 아닐 때 모든 변형에 쓸 RESERVATION_STRATEGY
#   K6_ENV_FOR_<변형>    그 변형에서만 k6 에 넘길 -e 인자
set -euo pipefail

OUT="$1"; SCENARIO="$2"; shift 2
VARIANTS=("$@")
RUNS="${RUNS:-3}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose -p concert-bench -f docker-compose.yml -f compose.bench.yml)
BASE_URL="http://127.0.0.1:18080"

# 측정 스택에서만 쓰고 버리는 값이다. 어디에도 저장하지 않는다.
export POSTGRES_PASSWORD="bench-$(openssl rand -hex 8)"
export DB_PASSWORD="$POSTGRES_PASSWORD"
export JWT_SECRET="$(openssl rand -hex 32)"

if [ -e "$OUT/environment.json" ]; then
    echo "[ERROR] 근거가 이미 있습니다. 새 폴더를 지정하세요: $OUT" >&2
    exit 1
fi
mkdir -p "$OUT"

cleanup() { "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT

for variant in "${VARIANTS[@]}"; do
    var_name="STRATEGY_FOR_${variant//-/_}"
    export RESERVATION_STRATEGY="${!var_name:-${DEFAULT_STRATEGY:-$variant}}"
    k6_var_name="K6_ENV_FOR_${variant//-/_}"
    echo "=== [$variant] RESERVATION_STRATEGY=$RESERVATION_STRATEGY"
    cleanup
    "${COMPOSE[@]}" up -d --build --wait app >/dev/null
    # 헬스 체크는 데모 데이터 초기화보다 먼저 통과한다. 회차가 생길 때까지 기다린다.
    for _ in $(seq 1 60); do
        curl -fsS "$BASE_URL/api/admin/load-test/summary?scheduleId=${SCHEDULE_ID:-1}" >/dev/null 2>&1 && break
        sleep 1
    done
    mkdir -p "$OUT/$variant"

    for run in $(seq 0 "$RUNS"); do
        prefix="$OUT/$variant/run-$run"
        echo "--- [$variant] run-$run"
        # 시나리오의 임계값 실패(종료 코드 99)는 기록하고 계속한다. 판정은 요약 단계에서 한다.
        set +e
        # shellcheck disable=SC2086
        k6 run --quiet -e BASE_URL="$BASE_URL" ${K6_ENV:-} ${!k6_var_name:-} \
            --summary-export "$prefix.summary.json" \
            --out "json=$prefix.points.json" \
            "$SCENARIO" > "$prefix.k6.log" 2>&1
        echo "$?" > "$prefix.exit"
        set -e
        # k6 요약에는 setup 이 돌려준 사용자 토큰이 그대로 들어간다. 수치만 남기고 지운다.
        python3 -I -c 'import json,sys; p=sys.argv[1]; d=json.load(open(p)); d["setup_data"]="측정용 사용자 토큰이 들어 있어 지웠다 (scripts/bench/run-story.sh)"; json.dump(d, open(p,"w"), ensure_ascii=False, indent=4)' "$prefix.summary.json"
        curl -fsS "$BASE_URL/api/admin/load-test/summary?scheduleId=${SCHEDULE_ID:-1}" > "$prefix.final.json"
        gzip -f "$prefix.points.json"
    done

    if [ ! -e "$OUT/environment.json" ]; then
        python3 -I scripts/bench/record-environment.py "$OUT/environment.json" "$SCENARIO" "$RUNS" "${K6_ENV:-}"
    fi
    "${COMPOSE[@]}" logs app 2>/dev/null | grep -E "예매 전략 선택|Started .*Application" > "$OUT/$variant/app-start.log" || true
done

python3 -I scripts/bench/summarize.py "$OUT"
echo "=== 완료: $OUT/summary.json"
