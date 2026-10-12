package com.concert.booking.domain;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Entity
@Table(name = "concerts")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Concert {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String title;

    private String description;

    @Column(nullable = false)
    private String venue;

    @Column(nullable = false)
    private String artist;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ConcertStatus status = ConcertStatus.PUBLISHED;

    public static Concert draft(String title, String description, String venue, String artist) {
        Concert concert = create(title, description, venue, artist);
        concert.status = ConcertStatus.DRAFT;
        return concert;
    }

    public void publish() { this.status = ConcertStatus.PUBLISHED; }
    public boolean isPublished() { return status == ConcertStatus.PUBLISHED; }
    public void updateDescription(String description) { this.description = description; }


    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = LocalDateTime.now();
    }

    public static Concert create(String title, String description, String venue, String artist) {
        Concert concert = new Concert();
        concert.title = title;
        concert.description = description;
        concert.venue = venue;
        concert.artist = artist;
        return concert;
    }
}
