package com.concert.booking.dto.operations;

import com.concert.booking.common.util.ApiTime;
import com.concert.booking.domain.*;
import com.concert.booking.dto.concert.SeatResponse;
import jakarta.validation.constraints.*;

import java.time.*;
import java.util.List;
import java.util.UUID;

public final class OperationsDtos {
    private OperationsDtos() {}

    public record CreateConcert(@NotBlank @Size(max = 255) String title,
                                @NotBlank @Size(max = 255) String artist,
                                @NotBlank @Size(max = 255) String venue,
                                @Size(max = 10000) String description) {}
    public record Description(@NotNull @Size(max = 10000) String description) {}
    public record PrepareSchedule(@NotNull LocalDate scheduleDate, @NotNull LocalTime startTime,
                                  @NotNull LocalDateTime salesOpenAt, @NotNull LocalDateTime salesCloseAt,
                                  @Min(1) @Max(30) int rows, @Min(1) @Max(40) int seatsPerRow,
                                  @Min(0) @Max(1000000) int price, @NotBlank @Size(max = 10) String section) {}
    public record ScheduleView(Long id, LocalDate scheduleDate, LocalTime startTime,
                               OffsetDateTime salesOpenAt, OffsetDateTime salesCloseAt,
                               boolean salesClosed, List<SeatResponse> seats) {
        public static ScheduleView from(ConcertSchedule s, List<Seat> seats) {
            return new ScheduleView(s.getId(), s.getScheduleDate(), s.getStartTime(),
                    ApiTime.toOffset(s.getSalesOpenAt()), ApiTime.toOffset(s.getSalesCloseAt()), s.isSalesClosed(),
                    seats.stream().map(SeatResponse::from).toList());
        }
    }
    public record ConcertView(Long id, String title, String artist, String venue, String description,
                              ConcertStatus status, List<ScheduleView> schedules) {}
    public record Admission(Long seatId, String section, int rowNumber, int seatNumber,
                            OffsetDateTime admittedAt) {
        public static Admission from(ReservationSeat rs) {
            Seat s = rs.getSeat();
            return new Admission(s.getId(), s.getSection(), s.getRowNumber(), s.getSeatNumber(), ApiTime.toOffset(rs.getAdmittedAt()));
        }
    }
    public record BookingView(Long id, UUID reservationKey, String customer, ReservationStatus status,
                              String concertTitle, LocalDate scheduleDate, LocalTime startTime,
                              int totalAmount, List<Admission> seats) {
        public static BookingView from(Reservation r) {
            return new BookingView(r.getId(), r.getReservationKey(), r.getUser().getNickname(), r.getStatus(),
                    r.getSchedule().getConcert().getTitle(), r.getSchedule().getScheduleDate(), r.getSchedule().getStartTime(),
                    r.getTotalAmount(), r.getReservationSeats().stream().map(Admission::from).toList());
        }
    }
}
