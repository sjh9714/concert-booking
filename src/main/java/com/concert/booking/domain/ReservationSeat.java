package com.concert.booking.domain;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "reservation_seats")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class ReservationSeat {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "reservation_id", nullable = false)
    private Reservation reservation;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "seat_id", nullable = false)
    private Seat seat;

    @Column(name = "admitted_at")
    private java.time.LocalDateTime admittedAt;

    @Column(name = "admitted_by")
    private Long admittedBy;

    public void admit(Long operatorId) {
        if (admittedAt == null) {
            admittedAt = java.time.LocalDateTime.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
            admittedBy = operatorId;
        }
    }

    public static ReservationSeat create(Reservation reservation, Seat seat) {
        ReservationSeat rs = new ReservationSeat();
        rs.reservation = reservation;
        rs.seat = seat;
        return rs;
    }
}
