package com.concert.booking.controller;

import com.concert.booking.dto.operations.OperationsDtos.*;
import com.concert.booking.service.auth.CustomUserDetails;
import com.concert.booking.service.operations.OperationsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Profile;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@Profile("service")
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class OperationsController {
    private final OperationsService service;

    @GetMapping("/concerts") public List<ConcertView> list() { return service.list(); }
    @GetMapping("/concerts/{id}") public ConcertView detail(@PathVariable Long id) { return service.detail(id); }
    @PostMapping("/concerts") @ResponseStatus(HttpStatus.CREATED)
    public ConcertView create(@Valid @RequestBody CreateConcert request) { return service.create(request); }
    @PostMapping("/concerts/{id}/schedules") @ResponseStatus(HttpStatus.CREATED)
    public ScheduleView schedule(@PathVariable Long id, @Valid @RequestBody PrepareSchedule request) { return service.prepare(id, null, request); }
    @PutMapping("/concerts/{id}/schedules/{scheduleId}")
    public ScheduleView schedule(@PathVariable Long id, @PathVariable Long scheduleId, @Valid @RequestBody PrepareSchedule request) { return service.prepare(id, scheduleId, request); }
    @PostMapping("/concerts/{id}/publish") public ConcertView publish(@PathVariable Long id) { return service.publish(id); }
    @PatchMapping("/concerts/{id}/description")
    public ConcertView description(@PathVariable Long id, @Valid @RequestBody Description request) { return service.description(id, request); }
    @PostMapping("/concerts/{id}/schedules/{scheduleId}/close")
    public ScheduleView close(@PathVariable Long id, @PathVariable Long scheduleId) { return service.close(id, scheduleId); }
    @GetMapping("/schedules/{id}/reservations") public Page<BookingView> bookings(@PathVariable Long id, @RequestParam(defaultValue = "0") int page) { return service.bookings(id, page); }
    @GetMapping("/reservations") public BookingView lookup(@RequestParam UUID key) { return service.lookup(key); }
    @PostMapping("/reservations/{id}/seats/{seatId}/admit")
    public Admission admit(@PathVariable Long id, @PathVariable Long seatId, @AuthenticationPrincipal CustomUserDetails user) { return service.admit(id, seatId, user.getUserId()); }
}
