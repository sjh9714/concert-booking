/**
 * Scenario Retry: 응답을 못 받은 사용자가 같은 요청을 다시 보낸다
 *
 * 예매와 결제는 서버에서 끝났는데 응답이 사용자에게 닿지 않은 상황을 흉내 낸다.
 * 사용자마다 예매 요청을 두 번, 결제 요청을 두 번 보낸다. 두 번째가 재시도다.
 *
 * KEY_MODE=same   재시도가 첫 요청과 같은 Idempotency-Key 를 쓴다.
 * KEY_MODE=fresh  재시도마다 새 키를 쓴다. 멱등 키가 없는 클라이언트와 같다.
 *
 * 보는 값
 * - retry_ok        재시도가 성공 응답(201)을 받은 횟수. 사용자가 "됐다"는 것을 아는 횟수다.
 * - retry_rejected  재시도가 오류 응답을 받은 횟수. 실제로는 처리됐는데 실패로 보인다.
 * - 마지막에 예약과 결제가 사용자 수와 같은지, 같은 좌석과 같은 예약에 두 건이 없는지.
 */
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { SCHEDULE_ID } from './config.js';
import { directReserve, getSeats, issueQueueToken, pay, resetLoadTestData, setupUsers, summary } from './helpers.js';

const firstOk = new Counter('first_ok');
const retryOk = new Counter('retry_ok');
const retryRejected = new Counter('retry_rejected');
const retrySameResult = new Counter('retry_same_result');
const requestFail = new Counter('request_fail');

const USERS = parseInt(__ENV.VUS || '50');
const KEY_MODE = __ENV.KEY_MODE || 'same';

export const options = {
    scenarios: {
        retry: { executor: 'per-vu-iterations', vus: USERS, iterations: 1, maxDuration: '90s' },
    },
    thresholds: {
        request_fail: ['count==0'],  // 첫 요청은 모두 성공해야 한다
    },
};

export function setup() {
    const fixture = resetLoadTestData(SCHEDULE_ID, USERS);
    const users = setupUsers(USERS);
    const seatsRes = getSeats(users[0].token, fixture.concertId, SCHEDULE_ID);
    const seatIds = JSON.parse(seatsRes.body).filter(s => s.status === 'AVAILABLE').slice(0, USERS).map(s => s.id);
    const queueTokens = users.map(user => issueQueueToken(user.token, SCHEDULE_ID));
    const missing = queueTokens.filter(t => !t).length;
    if (users.length !== USERS || seatIds.length !== USERS || missing > 0) {
        throw new Error(`Scenario Retry setup failed: users=${users.length}, seats=${seatIds.length}, missing queue tokens=${missing}`);
    }
    return { users, seatIds, queueTokens, stamp: Date.now() };
}

function key(kind, data, attempt) {
    const base = `${kind}-${data.stamp}-${__VU}`;
    return KEY_MODE === 'same' ? base : `${base}-attempt-${attempt}`;
}

function record(first, retry, sameResult) {
    if (first.status !== 201) {
        requestFail.add(1);
        console.log(`[VU ${__VU}] 첫 요청 실패: ${first.status} - ${first.body}`);
        return;
    }
    firstOk.add(1);
    if (retry.status === 201) {
        retryOk.add(1);
        if (sameResult) retrySameResult.add(1);
    } else {
        retryRejected.add(1);
    }
}

export default function (data) {
    const i = __VU - 1;
    const user = data.users[i];

    const reserveFirst = directReserve(user.token, SCHEDULE_ID, [data.seatIds[i]], data.queueTokens[i], key('reserve', data, 1));
    const reserveRetry = directReserve(user.token, SCHEDULE_ID, [data.seatIds[i]], data.queueTokens[i], key('reserve', data, 2));
    const reservationId = reserveFirst.status === 201 ? JSON.parse(reserveFirst.body).id : null;
    record(reserveFirst, reserveRetry,
        reserveRetry.status === 201 && JSON.parse(reserveRetry.body).id === reservationId);
    if (!reservationId) return;

    const payFirst = pay(user.token, reservationId, key('pay', data, 1));
    const payRetry = pay(user.token, reservationId, key('pay', data, 2));
    record(payFirst, payRetry,
        payFirst.status === 201 && payRetry.status === 201 && JSON.parse(payRetry.body).id === JSON.parse(payFirst.body).id);
}

export function teardown() {
    const s = summary(SCHEDULE_ID);
    check(s, {
        'one reservation per user': (x) => x.reservationCount === USERS,
        'one payment per user': (x) => x.paymentCount === USERS,
        'no seat has two reservations': (x) => x.duplicateSeatReservationCount === 0,
        'no reservation has two payments': (x) => x.duplicatePaymentCount === 0,
    });
    console.log(`[Teardown] Scenario Retry (${KEY_MODE}): 사용자 ${USERS}명, 예약 ${s.reservationCount}건, 결제 ${s.paymentCount}건, ` +
        `중복 예약 좌석 ${s.duplicateSeatReservationCount}개, 중복 결제 ${s.duplicatePaymentCount}건`);
}
