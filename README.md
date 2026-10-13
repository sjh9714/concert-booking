# Concert Booking

> 소규모 공연의 등록부터 예매와 좌석별 입장까지 이어지는 공연 예매 서비스

Concert Booking은 공연을 준비하는 운영자와 좌석을 예매하는 관객을 위한 개인 프로젝트입니다. 한 운영 조직이 여러 공연을 관리하고, 관객은 자신의 예매 상태와 입장할 좌석을 확인합니다.

## 어떤 서비스를 만들었나요?

공연 운영은 좌석 판매로 끝나지 않습니다. 공개 전에 회차와 가격을 준비하고, 관객의 결제·취소를 반영하며, 현장에서 같은 좌석이 중복 입장되지 않도록 확인해야 합니다. 이 흐름을 실제 API에 연결한 작은 서비스입니다.

## 예매 흐름

1. 운영자가 공연 소개, 회차, 판매 기간, 좌석과 가격을 입력하고 미리 봅니다.
2. 준비한 공연을 공개합니다. 관객은 판매 중인 회차에서 좌석을 고릅니다.
3. 관객이 좌석을 5분간 선점하고 남은 시간 안에 테스트 결제합니다.
4. 내 예매에서 상태를 확인하거나 취소 조건을 만족하는 예약을 전체 취소합니다.
5. 관객의 예약번호를 운영자가 조회하고 좌석별로 입장을 처리합니다.

## 화면과 주요 기능

![Concert Booking의 공연 준비와 공개 화면](docs/assets/screens/operations-desktop.png)

로컬 실제 API로 공연 회차와 좌석을 준비한 운영자 화면입니다.

| 기능 | 사용자가 할 수 있는 일 |
|---|---|
| 공연 준비 | 소개·회차·판매 기간·행과 열·가격을 입력하고 공개합니다. |
| 좌석 예매 | 선택 가능한 좌석을 함께 선점하고 테스트 결제로 확정합니다. |
| 예약 관리 | 본인의 예약을 조회하고 미결제 예약 또는 취소 가능한 확정 예약을 취소합니다. |
| 공연 운영 | 회차별 예약 현황을 보고 판매를 조기 마감하거나 소개를 수정합니다. |
| 입장 확인 | 운영자가 예약번호를 조회하고 예약에 포함된 좌석을 한 번씩 입장 처리합니다. |

<details>
<summary>모바일 예매 확인</summary>

<img src="docs/assets/screens/admission-mobile.png" alt="관객이 확정 예약과 입장 처리 상태를 확인하는 모바일 화면" width="320" />

</details>

## 현재 범위

공개 후 좌석 배치·가격·공연 시각은 바꿀 수 없습니다. 결제 후 취소는 공연 시작 전이며 입장 처리된 좌석이 없을 때 예약 전체에 대해 가능합니다. 결제 취소 상태와 좌석 반환을 함께 반영합니다.

실제 카드 결제·금전 환불·부분 취소·QR 스캔은 제공하지 않습니다. **테스트 결제**이며 실제 이용자 수요나 상용 공연 운영을 검증한 프로젝트는 아닙니다.

## 로컬에서 실행하기

Python 3와 Docker가 필요합니다.

```sh
python3 scripts/init-service-env.py
docker compose --env-file .env.service -p concert-service -f compose.service.yml up -d --build --wait
```

`http://localhost:4176`에서 관객 계정을 만들 수 있습니다. 운영자는 생성한 `.env.service`의 `DEMO_OPERATOR_EMAIL`과 `DEMO_OPERATOR_PASSWORD`로 로그인하면 공연 운영 메뉴가 표시됩니다. API는 `http://localhost:18082`입니다. 초기화 스크립트는 기존 환경 파일을 덮어쓰지 않으며 이 파일은 Git에 올리지 않습니다.

```sh
# 종료하되 로컬 DB 데이터 보존
docker compose --env-file .env.service -p concert-service -f compose.service.yml stop
```

## 사용 기술

| 영역 | 기술 |
|---|---|
| 웹 | React · TypeScript · Vite |
| API | Java 21 · Spring Boot · Spring MVC · JPA |
| 데이터·실행 | PostgreSQL · Docker Compose |

## 개발 자료

[서비스와 코드 안내](docs/SERVICE_GUIDE.md) · [검증 기록](docs/VERIFICATION.md) · [과거 동시성 실험](docs/ARCHITECTURE.md) · [이미지 출처](docs/assets/README.md)

개인 프로젝트로 AI 지원 구현과 로컬 검증을 진행했습니다. 기술 선택과 실험 기록은 개발 문서에서 설명합니다.
