package com.concert.booking.repository;

import com.concert.booking.domain.Concert;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ConcertRepository extends JpaRepository<Concert, Long> {
    java.util.List<Concert> findByStatusOrderByCreatedAtDesc(com.concert.booking.domain.ConcertStatus status);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select c from Concert c where c.id = :id")
    java.util.Optional<Concert> findByIdForUpdate(@org.springframework.data.repository.query.Param("id") Long id);
}
