package com.concert.booking.dto.concert;

import com.concert.booking.domain.ConcertSchedule;
import com.concert.booking.common.util.ApiTime;

import java.time.LocalDate;
import java.time.LocalTime;

public record ConcertScheduleResponse(
        Long id,
        Long concertId,
        LocalDate scheduleDate,
        LocalTime startTime,
        int totalSeats,
        int availableSeats,
        String timeZone,
        java.time.OffsetDateTime salesOpenAt,
        java.time.OffsetDateTime salesCloseAt,
        String bookingStatus
) {
    public static ConcertScheduleResponse from(ConcertSchedule schedule) {
        return from(schedule, schedule.getAvailableSeats());
    }

    public static ConcertScheduleResponse from(ConcertSchedule schedule, int availableSeats) {
        return new ConcertScheduleResponse(
                schedule.getId(),
                schedule.getConcert().getId(),
                schedule.getScheduleDate(),
                schedule.getStartTime(),
                schedule.getTotalSeats(),
                availableSeats,
                ApiTime.ZONE_ID,
                ApiTime.toOffset(schedule.getSalesOpenAt()),
                ApiTime.toOffset(schedule.getSalesCloseAt()),
                schedule.isOnSale(java.time.LocalDateTime.now()) ? "OPEN"
                        : schedule.getSalesOpenAt() != null && java.time.LocalDateTime.now().isBefore(schedule.getSalesOpenAt()) && !schedule.isSalesClosed()
                        ? "UPCOMING" : "CLOSED"
        );
    }
}
