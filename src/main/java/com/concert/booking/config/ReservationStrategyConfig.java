package com.concert.booking.config;

import com.concert.booking.service.reservation.DistributedLockReservationService;
import com.concert.booking.service.reservation.OptimisticLockReservationService;
import com.concert.booking.service.reservation.PessimisticLockReservationService;
import com.concert.booking.service.reservation.ReservationCancellationService;
import com.concert.booking.service.reservation.ReservationOrchestrator;
import com.concert.booking.service.reservation.ReservationQueryService;
import com.concert.booking.service.reservation.ReservationService;
import com.concert.booking.service.reservation.SeatLockReservationService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

@Slf4j
@org.springframework.context.annotation.Profile("!service")
@Configuration
public class ReservationStrategyConfig {

    @Bean
    @Primary
    public ReservationService reservationService(
            @Value("${reservation.strategy:pessimistic}") String strategy,
            PessimisticLockReservationService pessimistic,
            OptimisticLockReservationService optimistic,
            DistributedLockReservationService distributed,
            ReservationOrchestrator orchestrator,
            ReservationQueryService queries,
            ReservationCancellationService cancellations) {
        ReservationService selected = switch (strategy) {
            case "optimistic" -> optimistic;
            case "distributed" -> distributed;
            // 측정용. 좌석 행만 잠그고 회차의 잔여석 카운터는 갱신하지 않는다 (service 프로필의 기본 방식).
            // 실험 구성에서 카운터 경합을 없앤 경우와 나란히 재기 위해 고를 수 있게 둔다.
            case "seat-lock" -> new SeatLockReservationService(orchestrator, queries, cancellations);
            default -> pessimistic;
        };
        log.info("예매 전략 선택: {} → {}", strategy, selected.getClass().getSimpleName());
        return selected;
    }
}
