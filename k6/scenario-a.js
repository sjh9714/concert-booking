/**
 * Scenario A: 같은 좌석 동시 예약 (정합성 검증)
 *
 * 100명이 같은 좌석 1개를 동시에 예매한다. 정확히 1명만 성공해야 하고
 * 같은 좌석에 예약이 두 건 생기면 안 된다.
 *
 * 입장 토큰은 setup 에서 미리 받는다. 실제 예매에서도 사용자는 토큰을 받은 뒤
 * 예매 버튼을 누르고, 재려는 것은 그 순간 한 좌석에 몰리는 예약 요청이기 때문이다.
 * reserve_duration 은 예약 요청 한 번의 시간만 잰다.
 */
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { SCHEDULE_ID, VUS } from './config.js';
import { directReserve, getSeats, issueQueueToken, resetLoadTestData, setupUsers, summary } from './helpers.js';

const successCount = new Counter('reservation_success');
const failCount = new Counter('reservation_fail');
const unexpectedCount = new Counter('reservation_unexpected');
const reserveDuration = new Trend('reserve_duration', true);

export const options = {
    scenarios: {
        hot_seat: {
            executor: 'per-vu-iterations',
            vus: VUS,
            iterations: 1,
            maxDuration: '60s',
        },
    },
    thresholds: {
        reservation_success: ['count==1'],     // 정확히 1명만 성공
        reservation_unexpected: ['count==0'],  // 실패는 모두 '이미 선점된 좌석' 응답이어야 한다
    },
};

export function setup() {
    const fixture = resetLoadTestData(SCHEDULE_ID, VUS);
    const users = setupUsers(VUS);

    const seatsRes = getSeats(users[0].token, fixture.concertId, SCHEDULE_ID);
    const seats = JSON.parse(seatsRes.body);
    const targetSeatId = seats.find(s => s.status === 'AVAILABLE').id;

    const queueTokens = users.map(user => issueQueueToken(user.token, SCHEDULE_ID));
    const missing = queueTokens.filter(t => !t).length;
    if (users.length !== VUS || missing > 0) {
        throw new Error(`Scenario A setup failed: users=${users.length}, missing queue tokens=${missing}`);
    }

    console.log(`[Setup] 사용자 ${users.length}명, 입장 토큰 ${queueTokens.length}개, 타겟 좌석 ID: ${targetSeatId}`);
    return { users, queueTokens, targetSeatId };
}

export default function (data) {
    const user = data.users[__VU - 1];
    const queueToken = data.queueTokens[__VU - 1];

    const start = Date.now();
    const res = directReserve(user.token, SCHEDULE_ID, [data.targetSeatId], queueToken);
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

export function teardown(data) {
    const finalSummary = summary(SCHEDULE_ID);
    check(finalSummary, {
        'exactly one reservation exists': (s) => s.reservationCount === 1,
        'no seat has two reservations': (s) => s.duplicateSeatReservationCount === 0,
        'exactly one seat is held': (s) => s.heldSeatCount === 1,
    });
    console.log(`[Teardown] Scenario A: 좌석 ${data.targetSeatId}, 예약 ${finalSummary.reservationCount}건, ` +
        `선점 좌석 ${finalSummary.heldSeatCount}개, 중복 예약 좌석 ${finalSummary.duplicateSeatReservationCount}개`);
}
