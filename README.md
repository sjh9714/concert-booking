# Concert Booking

> 공연 등록부터 **SSE 대기열 · 좌석 선점 · 결제 · 좌석별 입장**까지 구현하고, 인기 공연 오픈 순간의 동시성 장애 4가지를 같은 조건에서 재현 · 측정해 잠금 전략과 멱등성, Outbox로 해결한 예매 서비스

[포트폴리오 상세](https://sjh9714.vercel.app/projects/concert-booking) · [서비스 · 코드 안내](docs/SERVICE_GUIDE.md) · [아키텍처 설명](docs/ARCHITECTURE.md) · [락 전략 해설](docs/LOCK_STRATEGY_GUIDE.md) · [검증 기록](docs/VERIFICATION.md)

| 항목 | 내용 |
|---|---|
| 구분 | 개인 프로젝트 · 설계 · 구현 · 부하 재현 및 검증 전체 (2026.02 ~ 2026.04) |
| 기술 | Java 21 · Spring Boot 3.4 · PostgreSQL 16 · Redis(Redisson) · Apache Kafka · React · TypeScript · k6 |

## 서비스 소개와 주요 화면

관객은 공연 목록을 탐색하고, 트래픽이 몰리면 SSE 대기열을 거쳐 5분 유효 입장 토큰을 받은 뒤 좌석을 선점 · 결제합니다. 운영자는 회차 등록, 판매 조기 마감, 좌석별 입장 확인, 재고 정합성 대조 및 Kafka DLT 수동 재처리까지 수행할 수 있습니다.

<table>
  <tr>
    <td align="center" width="38%" valign="bottom"><img src="docs/assets/screens/seat-selection.png" alt="관객 좌석 선택과 선점 화면" width="100%" /><br/><sub><b>1. 좌석 선택 · 선점</b><br/>행 단위 잠금 · 5분 선점</sub></td>
    <td align="center" width="33%" valign="bottom"><img src="docs/assets/screens/demo-desktop.png" alt="관객 예매 확정 티켓 화면" width="100%" /><br/><sub><b>2. 예매 확정 · 티켓</b><br/>Idempotency-Key 결제 보호</sub></td>
    <td align="center" width="29%" valign="bottom"><img src="docs/assets/screens/operations-desktop.png" alt="운영자 공연 회차 준비와 판매 관리 화면" width="100%" /><br/><sub><b>3. 운영자 회차 관리</b><br/>판매 마감 · 좌석별 입장</sub></td>
  </tr>
</table>

| 기능 | 사용자 · 운영자 흐름 | 연결 컨트롤러 · 핵심 서비스 |
|---|---|---|
| **공연 탐색 · 준비** | 공연 소개 · 회차 · 좌석 배치 조회 및 운영자 등록 · 공개 | `ConcertController` · `OperationsController` |
| **SSE 대기열** | 실시간 대기 순번 전달 및 5분 유효 입장 토큰 발급 | `QueueController` · `QueueService` (Redis) |
| **좌석 선점 · 결제** | 5분 좌석 선점 · 테스트 결제 확정 · `Idempotency-Key` 재시도 보호 | `ReservationController` · `PaymentController` |
| **취소 · 이벤트 복구** | 예약 취소 시 Outbox 기록 → Kafka 좌석 반환 · DLT 수동 Replay | `ReservationCancellationService` · `SeatReleaseConsumer` |
| **입장 · 정합성 운영** | 예약 번호 조회 · 좌석별 1회 입장 처리 · 재고 대조 | `OperationsService` · `StockReconciliationService` |

## 시스템 구조

SSE 대기열을 통과한 요청만 예매 API로 진입합니다. 좌석 예약은 전략 패턴(`reservation.strategy`)으로 락 방식을 교체할 수 있게 설계했고, 취소 이벤트는 Transactional Outbox와 좌석 소유권 검사로 유실과 오해제를 막습니다.

```mermaid
flowchart LR
  Client["React 예매 웹앱<br/>SSE 순번 · 5분 입장 토큰"] -->|Token| API["Spring Boot 3.4<br/>좌석 행 잠금 · Idempotency-Key"]
  API --> PG["PostgreSQL 16<br/>좌석 행 · 멱등 키 · Outbox"]
  PG --> Relay["Outbox Publisher<br/>트랜잭션 커밋 후 발행"]
  Relay --> Kafka["Apache Kafka<br/>취소 이벤트 · DLT Replay"]
  Kafka --> Consumer["SeatReleaseConsumer<br/>좌석 소유권 대조 후 반환"]
```

## 도메인 상태와 정합성 경계

```mermaid
sequenceDiagram
  actor User as 예매자
  participant Queue as Redis SSE 대기열
  participant API as Booking API
  participant DB as PostgreSQL (좌석 행 · Outbox)
  participant Kafka as Kafka 취소 컨슈머

  User->>Queue: 대기열 진입
  Queue-->>User: 5분 입장 토큰 발급
  User->>API: 좌석 선점 (Idempotency-Key)
  API->>DB: 좌석 행 잠금 (SELECT FOR UPDATE / @Version)
  alt 정상 확보
    DB-->>API: HOLD (5분) + 멱등 키 저장
    API-->>User: 201 선점 완료 -> 결제 -> CONFIRMED
  else 좌석 충돌 / 재시도
    DB-->>API: 409 Conflict 또는 저장된 최초 응답 반환
    API-->>User: 최신 좌석표 갱신 · 중복 0건
  end
  User->>API: 예약 취소
  API->>DB: CANCELLED + Outbox 단일 트랜잭션 커밋
  DB->>Kafka: 취소 이벤트 발행 (장애 시 Outbox 보존)
  Kafka->>DB: 현재 예약 ID 소유권 일치 시에만 좌석 반환
```

## 주요 설계 결정과 트레이드오프 (2026-11-30 3회 반복 측정)

### 1. 같은 좌석 100명 동시 예매: 락 전략 3종 동일 조건 비교

| 방식 | 성공 | 실패 | 중복 | p95 (3회 범위) | 트레이드오프 |
|---|---:|---:|---:|---:|---|
| 비관적 락 (`SELECT FOR UPDATE`) | 1건 | 99&nbsp;건 | 0건 | 582ms (519~632) | 구현 단순 · DB 커넥션 점유 |
| 낙관적 락 (`@Version` + 3회 재시도) | 1건 | 99&nbsp;건 | 0건 | 577ms (517~672) | 경합 시 재시도 실패를 500→409 보강 필요 |
| Redis 분산 락 (Redisson) | 1건 | 99&nbsp;건 | 0건 | 764ms (732~889) | Redis 왕복 비용 추가 · 다중 DB 확장 유리 |

### 2. 서로 다른 좌석 50건: 공유 잔여석 카운터 제거 (`p95 1,476ms → 346ms`)

- **원인**: 좌석이 겹치지 않는데도 모든 예약이 회차의 잔여석 카운터 한 줄을 함께 수정해 낙관적 락에서 6~8건이 실패하고 지연이 튀었습니다.
- **설계**: 회차 행의 잔여석 카운터 갱신을 없애고 **좌석 행만 잠그는 방식**을 기본값으로 채택했습니다. 락 전략을 고르기 전에 **불필요한 공유 경합 지점을 먼저 제거**하는 쪽이 효과가 훨씬 컸습니다.

| 방식 (서로 다른 좌석 50건 동시) | 성공 | 실패 | p95 (3회 범위) |
|---|---:|---:|---:|
| 낙관적 락 + 잔여석 카운터 | 42~44건 | 6~8건 | 1,476ms (1245~1675) |
| 회차 행 잠금 + 잔여석 카운터 | 50건 | 0건 | 427ms (398~522) |
| 분산 락 + 회차 행 잠금 + 잔여석 카운터 | 50건 | 0건 | 634ms (509~845) |
| **좌석 행만 잠금 (카운터 갱신 제거)** | **50건** | **0건** | **346ms (224~412)** |

### 3. 응답 유실 재시도 100건: `Idempotency-Key`로 중복 0건 · 성공 응답 보장

- 좌석 잠금만으로는 중복 예약을 막아도, 응답을 놓친 사용자가 다시 눌렀을 때 "이미 예약됨" 오류를 받게 됩니다. `Idempotency-Key`와 처리 결과를 함께 저장해 재시도 100건 모두 처음과 동일한 예약 · 결제 결과를 반환했습니다(다른 좌석 본문은 409 거절).

### 4. 취소 이벤트 재전달 & 브로커 중단: 좌석 소유권 검사 + Transactional Outbox

- **설계 근거**: 이벤트 ID 중복표 대신 좌석이 현재 자신을 점유한 `reservation_id`를 기억하고 일치할 때만 반환하면, 중복 전달뿐 아니라 순서가 뒤바뀐 옛 취소 이벤트까지 단일 규칙으로 차단합니다.
- **결과**: 수정 전(`89e28b1`) 오해제 **50개 → 0개**, Kafka 20초 중단 중 취소 50건도 Outbox로 브로커 복구 후 2.6~7.9초 안에 전량 반환했습니다.

<details>
<summary>측정 환경 및 원본 근거 파일 (2026-11-30)</summary>

- **환경**: Apple M4 · 16GB · Docker Desktop (앱 · PostgreSQL · Kafka 각 CPU 2 · 2GB, Redis CPU 1 · 512MB) · 워밍업 1회 + 본측정 3회
- **근거**: [`hot-seat/summary.json`](docs/evidence/2026-11-30-hot-seat/summary.json) · [`counter-row/summary.json`](docs/evidence/2026-11-30-counter-row/summary.json) · [`retry/summary.json`](docs/evidence/2026-11-30-retry/summary.json) · [`cancel-replay/summary.json`](docs/evidence/2026-11-30-cancel-replay/summary.json)

</details>

## 코드 읽기 지도 (Start Here)

| 관심 주제 | 핵심 파일 | 확인할 내용 |
|---|---|---|
| 좌석 행 잠금 · 락 3종 전략 | [`SeatLockReservationService.java`](src/main/java/com/concert/booking/service/reservation/SeatLockReservationService.java) · [`ReservationStrategyConfig.java`](src/main/java/com/concert/booking/config/ReservationStrategyConfig.java) | 카운터 없는 좌석 행 잠금 및 비관적 · 낙관적 · 분산 락 전략 교체 |
| 멱등 키 처리 | [`ReservationIdempotencyService.java`](src/main/java/com/concert/booking/service/reservation/ReservationIdempotencyService.java) | 요청 키 저장 · 동일 결과 재생 · 본문 불일치 거절 |
| Outbox 발행 · 릴레이 | [`OutboxEventService.java`](src/main/java/com/concert/booking/service/outbox/OutboxEventService.java) · [`OutboxRelayService.java`](src/main/java/com/concert/booking/service/outbox/OutboxRelayService.java) | 취소 커밋과 Outbox 기록 단일 트랜잭션 결합 |
| 좌석 소유권 검사 · DLT | [`SeatReleaseConsumer.java`](src/main/java/com/concert/booking/consumer/SeatReleaseConsumer.java) · [`DltReplayService.java`](src/main/java/com/concert/booking/service/kafka/DltReplayService.java) | 옛 취소 이벤트 오해제 차단 및 실패 이벤트 수동 재처리 |
| 핵심 통합 테스트 | [`OutboxIntegrationTest.java`](src/test/java/com/concert/booking/integration/OutboxIntegrationTest.java) · [`SeatReleaseIdempotencyIntegrationTest.java`](src/test/java/com/concert/booking/integration/SeatReleaseIdempotencyIntegrationTest.java) | 브로커 장애 · 재전달 · 멱등성 자동 검증 |

## 실행 및 검증

```sh
# 1. 기본 서비스 실행 (PostgreSQL + 좌석 행 잠금 · http://localhost:4176)
python3 scripts/init-service-env.py
docker compose --env-file .env.service -p concert-service -f compose.service.yml up -d --build --wait

# 2. 단위 · 통합 테스트
./gradlew test

# 3. 동시성 시나리오 재현 (k6 필요)
scripts/bench/run-story.sh docs/evidence/<새 폴더> k6/scenario-a.js pessimistic optimistic distributed
scripts/bench/run-cancel-replay.sh docs/evidence/<새 폴더>
```

## 한계 및 문서

- 단일 장비(Apple M4)에서 앱 · DB · 부하 생성기를 함께 돌린 순간 경합(50~100명) 측정이며, 장기 지속 부하나 운영 SLO 주장이 아닙니다. 결제는 테스트 결제 구조입니다.
- **상세 문서**: [서비스 · 코드 안내](docs/SERVICE_GUIDE.md) · [구조 설명](docs/ARCHITECTURE.md) · [락 전략 해설](docs/LOCK_STRATEGY_GUIDE.md) · [검증 기록](docs/VERIFICATION.md) · [예전 측정 기록](docs/PERF_RESULT.md) · [이미지 출처](docs/assets/README.md)
