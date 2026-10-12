package com.concert.booking.service.operations;

import com.concert.booking.common.exception.*;
import com.concert.booking.domain.*;
import com.concert.booking.dto.operations.OperationsDtos.*;
import com.concert.booking.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Profile;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

@Service
@Profile("service")
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class OperationsService {
    private final ConcertRepository concerts;
    private final ConcertScheduleRepository schedules;
    private final SeatRepository seats;
    private final ReservationRepository reservations;

    public List<ConcertView> list() {
        return concerts.findAll().stream().sorted(Comparator.comparing(Concert::getId).reversed())
                .map(this::view).toList();
    }

    public ConcertView detail(Long id) { return view(concerts.findById(id).orElseThrow(this::notFound)); }

    @Transactional
    public ConcertView create(CreateConcert request) {
        return view(concerts.save(Concert.draft(request.title().trim(), request.description(), request.venue().trim(), request.artist().trim())));
    }

    @Transactional
    public ScheduleView prepare(Long concertId, Long scheduleId, PrepareSchedule request) {
        Concert concert = concerts.findByIdForUpdate(concertId).orElseThrow(this::notFound);
        if (concert.isPublished()) throw new ConflictException("공개 후 회차, 좌석, 가격은 변경할 수 없습니다.");
        var starts = LocalDateTime.of(request.scheduleDate(), request.startTime());
        if (!starts.isAfter(LocalDateTime.now()) || !request.salesOpenAt().isBefore(request.salesCloseAt())
                || request.salesCloseAt().isAfter(starts)) {
            throw new BadRequestException("판매 시작은 마감보다 빨라야 하며 마감은 미래 공연 시작 이전이어야 합니다.");
        }
        ConcertSchedule schedule;
        if (scheduleId == null) {
            schedule = ConcertSchedule.create(concert, request.scheduleDate(), request.startTime(), request.rows() * request.seatsPerRow());
        } else {
            schedule = schedules.findByIdForUpdate(scheduleId).orElseThrow(this::notFound);
            if (!schedule.getConcert().getId().equals(concertId)) throw notFound();
            if (reservations.countByScheduleId(scheduleId) != 0) throw new ConflictException("예약 기록이 있는 회차는 변경할 수 없습니다.");
            seats.deleteAllInBatch(orderedSeats(scheduleId));
        }
        schedule.prepare(request.scheduleDate(), request.startTime(), request.salesOpenAt(), request.salesCloseAt(), request.rows() * request.seatsPerRow());
        schedules.save(schedule);
        List<Seat> layout = new ArrayList<>();
        for (int row = 1; row <= request.rows(); row++) {
            for (int col = 1; col <= request.seatsPerRow(); col++) layout.add(Seat.create(schedule, request.section().trim(), row, col, request.price()));
        }
        seats.saveAll(layout);
        return ScheduleView.from(schedule, layout);
    }

    @Transactional
    public ConcertView publish(Long id) {
        Concert concert = concerts.findByIdForUpdate(id).orElseThrow(this::notFound);
        if (concert.isPublished()) return view(concert);
        var sessions = schedules.findByConcertId(id);
        if (sessions.isEmpty() || sessions.stream().anyMatch(s -> s.getSalesCloseAt() == null
                || !s.getSalesCloseAt().isAfter(LocalDateTime.now()) || orderedSeats(s.getId()).isEmpty())) {
            throw new ConflictException("좌석과 판매 기간이 준비된 미래 회차가 필요합니다.");
        }
        concert.publish();
        return view(concert);
    }

    @Transactional
    public ConcertView description(Long id, Description request) {
        Concert concert = concerts.findByIdForUpdate(id).orElseThrow(this::notFound);
        concert.updateDescription(request.description());
        return view(concert);
    }

    @Transactional
    public ScheduleView close(Long concertId, Long scheduleId) {
        ConcertSchedule schedule = schedules.findByIdForUpdate(scheduleId).orElseThrow(this::notFound);
        if (!schedule.getConcert().getId().equals(concertId)) throw notFound();
        if (!schedule.getConcert().isPublished()) throw new ConflictException("공개된 공연만 판매를 마감할 수 있습니다.");
        schedule.closeSales();
        return ScheduleView.from(schedule, orderedSeats(scheduleId));
    }

    public Page<BookingView> bookings(Long scheduleId, int page) {
        if (page < 0 || !schedules.existsById(scheduleId)) throw new BadRequestException("회차와 페이지를 확인해주세요.");
        return reservations.findByScheduleIdOrderByCreatedAtDesc(scheduleId, PageRequest.of(page, 30)).map(BookingView::from);
    }

    public BookingView lookup(UUID key) {
        return BookingView.from(reservations.findByReservationKey(key).orElseThrow(this::notFound));
    }

    @Transactional
    public Admission admit(Long reservationId, Long seatId, Long operatorId) {
        // Cancellation, payment and admission always lock the reservation before changing its seats.
        Reservation reservation = reservations.findByIdForUpdate(reservationId).orElseThrow(this::notFound);
        if (reservation.getStatus() != ReservationStatus.CONFIRMED) throw new ConflictException("결제가 완료된 예약만 입장할 수 있습니다.");
        ReservationSeat seat = reservation.getReservationSeats().stream()
                .filter(rs -> rs.getSeat().getId().equals(seatId)).findFirst().orElseThrow(this::notFound);
        seat.admit(operatorId);
        return Admission.from(seat);
    }

    private ConcertView view(Concert c) {
        return new ConcertView(c.getId(), c.getTitle(), c.getArtist(), c.getVenue(), c.getDescription(), c.getStatus(),
                schedules.findByConcertId(c.getId()).stream().map(s -> ScheduleView.from(s, orderedSeats(s.getId()))).toList());
    }
    private List<Seat> orderedSeats(Long id) { return seats.findByScheduleIdOrderBySectionAscRowNumberAscSeatNumberAsc(id); }
    private ResourceNotFoundException notFound() { return new ResourceNotFoundException("요청한 공연, 회차 또는 예약을 찾을 수 없습니다."); }
}
