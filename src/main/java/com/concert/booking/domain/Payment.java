package com.concert.booking.domain;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "payments")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Payment {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "payment_key", nullable = false, unique = true)
    private UUID paymentKey;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "reservation_id", nullable = false)
    private Reservation reservation;

    @Column(name = "idempotency_key", nullable = false, length = 120)
    private String idempotencyKey;

    @Column(nullable = false)
    private Integer amount;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PaymentStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = LocalDateTime.now();
    }

    public void refund() {
        if (status == PaymentStatus.REFUNDED) return;
        if (status != PaymentStatus.COMPLETED) throw new IllegalStateException("완료된 테스트 결제만 취소할 수 있습니다.");
        status = PaymentStatus.REFUNDED;
    }

    public static Payment create(Reservation reservation, int amount, String idempotencyKey) {
        Payment payment = new Payment();
        payment.paymentKey = UUID.randomUUID();
        payment.reservation = reservation;
        payment.idempotencyKey = idempotencyKey;
        payment.amount = amount;
        payment.status = PaymentStatus.COMPLETED;
        return payment;
    }
}
