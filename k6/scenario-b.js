/**
 * Scenario B: 서로 다른 좌석 동시 예약 (회차 카운터 경합)
 *
 * 50명이 같은 회차의 서로 다른 좌석을 동시에 예매한다. 좌석은 겹치지 않으므로
 * 50명 모두 성공해야 한다. 실패가 나온다면 좌석이 아니라 모든 예약이 함께 고치는
 * 회차의 잔여석 카운터 한 줄에서 부딪힌 것이다.
 *
 * 입장 토큰은 setup 에서 미리 받고, reserve_duration 은 예약 요청 한 번의 시간만 잰다.
 */
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { SCHEDULE_ID } from './config.js';
import { directReserve, getSeats, issueQueueToken, resetLoadTestData, setupUsers, summary } from './helpers.js';

const successCount = new Counter('reservation_success');
const failCount = new Counter('reservation_fail');
const unexpectedCount = new Counter('reservation_unexpected');
const reserveDuration = new Trend('reserve_duration', true);
const SCENARIO_VUS = parseInt(__ENV.VUS || '50');

export const options = {
    scenarios: {
        distributed: {
            executor: 'per-vu-iterations',
            vus: SCENARIO_VUS,
            iterations: 1,
            maxDuration: '60s',
        },
    },
    // 성공 수는 방식마다 다르게 나오는 것이 이 시나리오의 결과다. 임계값으로 막지 않는다.
    thresholds: {
        reservation_unexpected: ['count==0'],
    },
};

export function setup() {
    const fixture = resetLoadTestData(SCHEDULE_ID, SCENARIO_VUS);
    const users = setupUsers(SCENARIO_VUS);

    const seatsRes = getSeats(users[0].token, fixture.concertId, SCHEDULE_ID);
    const availableSeats = JSON.parse(seatsRes.body).filter(s => s.status === 'AVAILABLE');
    const seatIds = availableSeats.slice(0, SCENARIO_VUS).map(s => s.id);

    const queueTokens = users.map(user => issueQueueToken(user.token, SCHEDULE_ID));
    const missing = queueTokens.filter(t => !t).length;
    if (users.length !== SCENARIO_VUS || seatIds.length !== SCENARIO_VUS || missing > 0) {
        throw new Error(`Scenario B setup failed: users=${users.length}, seats=${seatIds.length}, missing queue tokens=${missing}`);
    }

    console.log(`[Setup] 사용자 ${users.length}명, 좌석 ${seatIds.length}개, 입장 토큰 ${queueTokens.length}개`);
    return { users, seatIds, queueTokens };
}

export default function (data) {
    const vuIndex = __VU - 1;
    const user = data.users[vuIndex];

    const start = Date.now();
    const res = directReserve(user.token, SCHEDULE_ID, [data.seatIds[vuIndex]], data.queueTokens[vuIndex]);
    reserveDuration.add(Date.now() - start);

    if (res.status === 201) {
        successCount.add(1);
    } else if (res.status === 409) {
        failCount.add(1);
    } else {
        unexpectedCount.add(1);
        console.log(`[VU ${__VU}] 예상 밖 응답: ${res.status} - ${res.body}`);
    }
}

export function teardown() {
    const finalSummary = summary(SCHEDULE_ID);
    check(finalSummary, {
        'no seat has two reservations': (s) => s.duplicateSeatReservationCount === 0,
        'held seats match reservations': (s) => s.heldSeatCount === s.reservationCount,
    });
    console.log(`[Teardown] Scenario B: 요청 ${SCENARIO_VUS}건, 예약 ${finalSummary.reservationCount}건, ` +
        `선점 좌석 ${finalSummary.heldSeatCount}개, 회차 잔여석 ${finalSummary.scheduleAvailableSeats}`);
}
