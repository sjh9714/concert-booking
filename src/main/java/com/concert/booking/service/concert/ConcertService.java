package com.concert.booking.service.concert;

import com.concert.booking.common.exception.BadRequestException;
import com.concert.booking.common.exception.ResourceNotFoundException;
import com.concert.booking.domain.Concert;
import com.concert.booking.domain.ConcertSchedule;
import com.concert.booking.domain.Seat;
import com.concert.booking.dto.concert.ConcertResponse;
import com.concert.booking.dto.concert.ConcertScheduleResponse;
import com.concert.booking.dto.concert.SeatResponse;
import com.concert.booking.repository.ConcertRepository;
import com.concert.booking.repository.ConcertScheduleRepository;
import com.concert.booking.repository.SeatRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ConcertService {

    private final ConcertRepository concertRepository;
    private final ConcertScheduleRepository concertScheduleRepository;
    private final SeatRepository seatRepository;

    public List<ConcertResponse> getConcerts() {
        // 목록에서 사람이 고르려면 언제 하는지와 자리가 남았는지를 알아야 한다.
        // 공연마다 회차를 한 번씩 더 부르지만 목록은 공연 몇 개짜리라 이 정도면 된다.
        // 공연 수가 늘면 회차를 한 번에 가져와 묶는 쪽으로 바꾼다.
        return concertRepository.findByStatusOrderByCreatedAtDesc(com.concert.booking.domain.ConcertStatus.PUBLISHED).stream()
                .map(concert -> ConcertResponse.from(
                        concert, concertScheduleRepository.findByConcertId(concert.getId()), availableForConcert(concert.getId())))
                .toList();
    }

    public ConcertResponse getConcert(Long concertId) {
        Concert concert = concertRepository.findById(concertId)
                .orElseThrow(() -> new ResourceNotFoundException("콘서트를 찾을 수 없습니다: " + concertId));
        if (!concert.isPublished()) throw new ResourceNotFoundException("공연을 찾을 수 없습니다.");
        return ConcertResponse.from(concert, concertScheduleRepository.findByConcertId(concertId), availableForConcert(concertId));
    }

    public List<ConcertScheduleResponse> getSchedules(Long concertId) {
        if (!concertRepository.findById(concertId).map(Concert::isPublished).orElse(false)) {
            throw new ResourceNotFoundException("콘서트를 찾을 수 없습니다: " + concertId);
        }
        List<ConcertSchedule> schedules = concertScheduleRepository.findByConcertId(concertId);
        return schedules.stream()
                .map(schedule -> ConcertScheduleResponse.from(schedule,
                        (int) seatRepository.countByScheduleIdAndStatus(schedule.getId(), com.concert.booking.domain.SeatStatus.AVAILABLE)))
                .toList();
    }

    private int availableForConcert(Long concertId) {
        return (int) seatRepository.countByScheduleConcertIdAndStatus(concertId, com.concert.booking.domain.SeatStatus.AVAILABLE);
    }

    public List<SeatResponse> getSeats(Long concertId, Long scheduleId) {
        ConcertSchedule schedule = concertScheduleRepository.findById(scheduleId)
                .orElseThrow(() -> new ResourceNotFoundException("스케줄을 찾을 수 없습니다: " + scheduleId));

        if (!schedule.getConcert().getId().equals(concertId)) {
            throw new BadRequestException("해당 콘서트의 스케줄이 아닙니다.");
        }

        if (!schedule.getConcert().isPublished()) throw new ResourceNotFoundException("공연을 찾을 수 없습니다.");
        List<Seat> seats =
                seatRepository.findByScheduleIdOrderBySectionAscRowNumberAscSeatNumberAsc(scheduleId);
        return seats.stream()
                .map(SeatResponse::from)
                .toList();
    }
}
