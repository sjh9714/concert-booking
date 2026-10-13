# 현재 예매 서비스 검증: 2026-10-12~13

공연 준비·공개부터 테스트 결제 취소·입장까지 로컬에서 검증했습니다. 과거 전략 비교 결과는 아래 이전 기록과 구분합니다.

## 기능과 화면

| 검사 | 이번 결과 |
|---|---|
| Java 전체 | 117개 통과, 건너뜀 0. 기존 회귀와 새 운영 기능 10개·마이그레이션 1개 포함 |
| 공개·권한 | 운영자만 관리, 초안 조회·예약 차단, 판매 기간·조기 마감, 공개 후 변경 제한 |
| 예약·결제 | 같은 좌석 중복 성공 방지, 여러 좌석 전부 성공 또는 롤백, 중복 키·결제 재요청, 결제와 만료 경쟁 |
| 확정 취소·입장 | 테스트 결제 취소와 좌석 반환 원자성, 취소·입장 경쟁, 중복 입장, 이전 취소가 새 소유 예약에 영향 없음 |
| 기존 데이터 | V7 예약·결제·좌석 소유권을 V8 마이그레이션 후 보존 |
| 웹 | 단위 14개, ESLint·TypeScript·빌드 통과 |
| 실제 API E2E | 데스크톱·모바일 6개 통과. 최종 취소 불가 사유 문구 수정 뒤 운영자·관객 2개 재확인 |
| 화면 확인 | 공연 준비·입장 확인 캡처 직접 확인, 모바일 가로 넘침 없음, 검사한 화면의 axe serious/critical 0 |
| 컨테이너 | 서비스용 PostgreSQL·앱·웹 빌드와 health 통과. 공개 배포 아님 |

재현 파일은 `ServiceBookingIntegrationTest`, `ServiceOperationsIntegrationTest`, `ServiceMigrationTest`, `web/e2e/service.spec.ts`, `web/e2e/operations.spec.ts`입니다. Java 통합 검사는 전용 Testcontainers PostgreSQL을 새로 만듭니다. Docker 이미지 빌드만으로 화면 성공을 대체하지 않았습니다.

[검사 집계와 종료 확인](evidence/service-v1-2026-10-12/verification.json)에 테스트별 집계, 명령, 서버 종료 상태를 남겼습니다. 검증을 마친 뒤 앱·웹·DB와 Docker Desktop을 중지하고 DB 볼륨은 보존했습니다. 4176·18082·15433 포트의 연결 종료를 확인했습니다. 원격 푸시와 배포는 수행하지 않았습니다.

## 혼합 요청 측정

[환경·코드 리비전](evidence/service-v1-2026-10-12/mixed/environment.json) · [요약](evidence/service-v1-2026-10-12/mixed/summary.json) · [1회 원표본](evidence/service-v1-2026-10-12/mixed/run-1.json) · [2회 원표본](evidence/service-v1-2026-10-12/mixed/run-2.json) · [3회 원표본](evidence/service-v1-2026-10-12/mixed/run-3.json)

- 코드 `00224d51e93ba304877b619b5471a6dddf9d4007`. Apple M4 10코어·16GiB, Docker VM 약 7.75GiB, Java 21·PostgreSQL 16. 클라이언트와 서버를 같은 컴퓨터에서 실행했습니다.
- 반복마다 새 공연 4개, 회차당 48석, 관객 12명. 동시 작업자 1·4·12명, 작업자마다 100회. 공연·좌석 조회 후 8개의 공유 좌석 중 하나를 선점하고, 매 4번째 성공 예약은 테스트 결제 후 취소합니다.
- 같은 흐름 1회 워밍업(`run-0.json`) 뒤 3회 측정. 성공·409 업무상 거절·시스템 오류를 분리하며 성공한 요청만 백분위를 계산합니다. 원표본을 정렬하는 nearest-rank 방식입니다.
- 각 회차의 요청 대상 크기는 같지만 이전에 생성한 측정 데이터를 지우지 않아 DB 전체 크기는 증가합니다. 실행 전 공연·좌석·예약 수를 각 원표본에 기록했습니다. 고정 크기 DB의 엄밀한 전후 비교가 아닙니다.

| 측정 | 1회 | 2회 | 3회 |
|---|---:|---:|---:|
| 전체 성공 요청 | 6,770 | 6,895 | 6,743 |
| 업무상 거절(409) | 194 | 139 | 204 |
| 시스템 오류 | 0 | 0 | 0 |
| 12명 조건 선점 성공/시도 | 1,006/1,200 | 1,061/1,200 | 996/1,200 |
| 성공한 선점 HTTP p95 | 11.24ms | 12.12ms | 9.87ms |
| 성공한 취소 HTTP p95 | 8.54ms | 8.89ms | 7.92ms |
| 측정 예약 중 종료되지 않은 건수 | 0 | 0 | 0 |

각 요청의 응답 지연과 DB `pg_stat_statements` 실행시간은 다른 수치입니다. SQL 누적 실행시간은 잔여석 집계 조회가 가장 컸습니다. 관측 평균은 0.195·0.231·0.258ms이며, 이것을 HTTP 응답시간으로 바꾸어 쓰지 않습니다. 약 100ms 간격의 잠금 관찰에서 동시 대기자는 최대 0·1·1명으로 잡혔고 더 짧은 대기는 놓칠 수 있습니다. [좌석 조회 실행 계획](evidence/service-v1-2026-10-12/mixed/query-plan.json)도 보관했습니다.

이 규모에서 캐시나 분산 처리를 추가해야 할 지속 병목은 확정하지 않았습니다. 동시 좌석 충돌은 의도한 업무상 거절입니다. 실제 티켓 오픈 부하, 공정한 대기 순서, 장시간 부하와 외부 네트워크 성능으로 일반화하지 않습니다.

## 측정 재현

먼저 README대로 실행한 뒤, SQL 통계용 선택 구성을 적용합니다. Node.js 22와 Python 3가 필요합니다. DB 볼륨을 지우지 않지만 PostgreSQL 컨테이너가 재시작되므로 로컬 검증 환경에서 사용합니다.

```sh
docker compose --env-file .env.service -p concert-service -f compose.service.yml -f compose.measure.yml up -d --wait
BENCH_DB_CONTAINER=concert-service-postgres-1 BENCH_OUTPUT=artifacts/my-local-run node scripts/measure-service.mjs
python3 scripts/summarize-service.py artifacts/my-local-run
```

이미 기록이 있는 폴더는 덮어쓰지 않습니다. 새 실행마다 다른 `BENCH_OUTPUT`을 지정합니다. 요약 스크립트는 전달한 폴더를 읽고, 인자를 생략하면 보존된 이번 원표본을 다시 계산합니다. 측정은 합성 관객과 공연을 만들며 운영자 자격 증명은 환경 파일에서만 읽고 원표본에 남기지 않습니다. 검사와 측정 후에는 같은 Compose의 `stop`으로 데이터를 보존합니다.

---

## 이전 구현 기록

아래는 2026-10-02에 수행한 이전 범위의 결과입니다.

# 검증 기록: 2026-10-02

## 재현

Java 21과 실행 중인 Docker가 필요합니다. 통합 테스트는 전용 Testcontainers DB를 사용합니다.

```sh
./gradlew test
./gradlew test --tests '*ServiceBookingIntegrationTest'
cd web
npm ci
npm run test:run
npm run lint
npm run build
npx playwright test -c playwright.service.config.ts
```

화면 검증 전 README의 `compose.service.yml`을 실행합니다. 기존 대기열 실험용 `playwright.config.ts`는 별도 환경용입니다.

## 확인 결과

- A 취소 → 좌석 반환 → B 재예약 → A 이벤트 재처리는 수정 전 `AVAILABLE`로 잘못 반환되어 실패했습니다. 소유권 검사 후 `HELD`와 B의 소유 예약 ID를 유지합니다.
- 새 기본 모드 7개: 토큰 없는 선점, DB 좌석 기반 잔여석, 즉시 취소·반환, 여러 좌석 롤백, 예약·결제 재처리, 만료·결제 경쟁, 같은/다른 좌석 동시 요청. PostgreSQL만 사용하는 구성으로 통과했습니다.
- 기존 테스트 포함 전체 **106개 통과, 건너뜀 0**. 첫 전체 실행의 DLT 테스트는 실제 취소 없이 취소 이벤트를 만드는 fixture를 수정했습니다. 취소 상태 선행 조건을 맞추고 기존 재처리 검증은 유지했습니다.
- 전체 재실행 중 Kafka 컨테이너 시작 시간 초과로 실행이 실패한 적이 있습니다. 이미지 빌드가 끝난 뒤 재실행하여 전체 통과를 확인했습니다.
- 프론트 단위 14개, lint·TypeScript·빌드 통과. 실제 API 기반 데스크톱·모바일 E2E 4개 통과: 가입→공연→선점→테스트 결제, 취소→같은 좌석 재예약. 기본 모드에서 `/api/queue/` 호출 0. 결제 확정 화면의 axe serious/critical 0, 화면 직접 확인.

## 동시 요청 기록

[원표본과 조건](evidence/2026-10-02/service-holds/summary.json): 같은 좌석 8개 중 성공 1/거절 7, 서로 다른 좌석 8개 중 성공 8/거절 0. 워밍업 없이 조건별 1회, Java 서비스 호출 시간(트랜잭션 포함)입니다. HTTP 부하 시험·전략 전후 개선율이 아닙니다. 원표본 CSV와 기준 커밋·미커밋 변경을 같이 보관합니다.

새 기본 모드의 대규모 처리량·운영 장애·실제 결제는 미검증입니다. 기존 수치는 [과거 성능 문서](PERF_RESULT.md)의 조건 안에서만 해석합니다.

## 공개 전 실행 설정

로컬 고정 DB 비밀번호 대신 `scripts/init-service-env.py`가 `.env.service`에 비밀번호와 서명 키를 생성합니다. 이 파일은 Git에서 제외하고 기존 파일은 덮어쓰지 않습니다. Compose는 `--env-file .env.service`를 명시하며, 값이 없으면 실행 전 실패합니다. 기존 DB와 다른 비밀번호로 다시 시작하지 않습니다.
