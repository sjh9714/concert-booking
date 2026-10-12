package com.concert.booking.domain;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Entity
@Table(name = "seats")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Seat {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "schedule_id", nullable = false)
    private ConcertSchedule schedule;

    @Column(nullable = false, length = 10)
    private String section;

    @Column(name = "row_number", nullable = false)
    private Integer rowNumber;

    @Column(name = "seat_number", nullable = false)
    private Integer seatNumber;

    @Column(nullable = false)
    private Integer price;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private SeatStatus status;

    @Column(name = "current_reservation_id")
    private Long currentReservationId;

    @Version
    private Long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = LocalDateTime.now();
    }

    public static Seat create(ConcertSchedule schedule, String section,
                              int rowNumber, int seatNumber, int price) {
        Seat seat = new Seat();
        seat.schedule = schedule;
        seat.section = section;
        seat.rowNumber = rowNumber;
        seat.seatNumber = seatNumber;
        seat.price = price;
        seat.status = SeatStatus.AVAILABLE;
        return seat;
    }

    // AVAILABLE → HELD
    public void hold() {
        if (this.status != SeatStatus.AVAILABLE) {
            throw new IllegalStateException("예매 가능한 좌석이 아닙니다. 현재 상태: " + this.status);
        }
        this.status = SeatStatus.HELD;
    }

    public void hold(Long reservationId) {
        java.util.Objects.requireNonNull(reservationId, "좌석 소유 예약이 필요합니다");
        hold();
        this.currentReservationId = reservationId;
    }

    public boolean isHeldBy(Long reservationId) {
        return status == SeatStatus.HELD && java.util.Objects.equals(currentReservationId, reservationId);
    }

    public void reserve(Long reservationId) {
        if (!isHeldBy(reservationId)) throw new IllegalStateException("해당 예약이 선점한 좌석이 아닙니다");
        reserve();
    }

    public boolean release(Long reservationId) {
        if (!isHeldBy(reservationId)) return false;
        release();
        return true;
    }

    public void releaseConfirmed(Long reservationId) {
        if (status != SeatStatus.RESERVED || !java.util.Objects.equals(currentReservationId, reservationId)) {
            throw new IllegalStateException("해당 예약이 소유한 확정 좌석이 아닙니다.");
        }
        status = SeatStatus.AVAILABLE;
        currentReservationId = null;
    }

    // HELD → RESERVED
    public void reserve() {
        if (this.status != SeatStatus.HELD) {
            throw new IllegalStateException("홀드 상태의 좌석만 확정할 수 있습니다. 현재 상태: " + this.status);
        }
        this.status = SeatStatus.RESERVED;
    }

    // HELD → AVAILABLE (만료/취소 시 좌석 반환)
    public void release() {
        if (this.status != SeatStatus.HELD) {
            throw new IllegalStateException("홀드 상태의 좌석만 반환할 수 있습니다. 현재 상태: " + this.status);
        }
        this.status = SeatStatus.AVAILABLE;
        this.currentReservationId = null;
    }
}
