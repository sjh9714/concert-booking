package com.concert.booking.service.reservation;

import org.springframework.beans.factory.annotation.Value;
import com.concert.booking.common.exception.ForbiddenException;
import com.concert.booking.common.exception.InvalidReservationStateException;
import com.concert.booking.common.exception.ReservationNotFoundException;
import com.concert.booking.domain.Reservation;
import com.concert.booking.domain.ReservationStatus;
import com.concert.booking.repository.ReservationRepository;
import com.concert.booking.service.outbox.OutboxEventService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
public class ReservationCancellationService {

    private final ReservationRepository reservationRepository;
    private final OutboxEventService outboxEventService;
    private final SeatReleaseService seatReleaseService;
    private final com.concert.booking.repository.PaymentRepository paymentRepository;
    private final com.concert.booking.repository.SeatRepository seatRepository;
    @Value("${reservation.service-mode:false}")
    private boolean serviceMode;

    @Transactional
    public void cancel(Long userId, Long reservationId) {
        Reservation reservation = reservationRepository.findByIdForUpdate(reservationId)
                .orElseThrow(() -> new ReservationNotFoundException("예매를 찾을 수 없습니다."));

        if (!reservation.getUser().getId().equals(userId)) {
            throw new ForbiddenException("본인의 예매만 취소할 수 있습니다.");
        }

        if (reservation.getStatus() == ReservationStatus.CANCELLED) {
            return;
        }
        if (serviceMode && reservation.getStatus() == ReservationStatus.CONFIRMED) {
            var now = java.time.LocalDateTime.now();
            if (!reservation.canCancelConfirmed(now)) {
                throw new com.concert.booking.common.exception.ConflictException("공연 시작 전이며 입장한 좌석이 없을 때만 취소할 수 있습니다.");
            }
            var payment = paymentRepository.findByReservationId(reservationId)
                    .orElseThrow(() -> new com.concert.booking.common.exception.ConflictException("테스트 결제 정보를 확인할 수 없습니다."));
            var seatIds = reservation.getReservationSeats().stream().map(rs -> rs.getSeat().getId()).sorted().toList();
            for (var seat : seatRepository.findAllByIdForUpdate(seatIds)) seat.releaseConfirmed(reservationId);
            payment.refund();
            reservation.cancelConfirmed(now);
            return;
        }
        if (!reservation.canCancel()) {
            throw new InvalidReservationStateException(
                    "대기 중인 예매만 취소할 수 있습니다. 현재 상태: " + reservation.getStatus());
        }

        reservation.cancel();
        if (serviceMode) seatReleaseService.releaseHeldSeats(reservationId, "USER_CANCELLED");
        else outboxEventService.saveReservationCancelled(reservation);
    }
}
