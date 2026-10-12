package com.concert.booking.config;

import com.concert.booking.domain.*;
import com.concert.booking.repository.*;
import com.concert.booking.service.auth.DemoAccount;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.util.UUID;

/** Only creates missing local demo records; never resets existing shows or reservations. */
@Component
@Profile("service & (demo | e2e) & !prod")
@RequiredArgsConstructor
public class ServiceDemoInitializer implements ApplicationRunner {
    private final UserRepository users;
    private final ConcertRepository concerts;
    private final ConcertScheduleRepository schedules;
    private final SeatRepository seats;
    private final PasswordEncoder passwords;
    @Value("${DEMO_OPERATOR_EMAIL:}") private String operatorEmail;
    @Value("${DEMO_OPERATOR_PASSWORD:}") private String operatorPassword;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!operatorEmail.isBlank() && !operatorPassword.isBlank() && users.findByEmail(operatorEmail).isEmpty()) {
            if (operatorPassword.length() < 12) throw new IllegalArgumentException("운영자 비밀번호는 12자 이상이어야 합니다.");
            users.save(User.createAdmin(operatorEmail, passwords.encode(operatorPassword), "공연 운영자"));
        }
        if (users.findByEmail(DemoAccount.EMAIL).isEmpty()) {
            users.save(User.create(DemoAccount.EMAIL, passwords.encode(UUID.randomUUID().toString()), DemoAccount.NICKNAME));
        }
        if (concerts.count() != 0) return;
        Concert concert = concerts.save(Concert.create("주말의 작은 무대", "가상의 소규모 공연입니다. 운영자와 관객의 예매 흐름을 체험할 수 있습니다.", "작은 홀", "주말 밴드"));
        ConcertSchedule schedule = ConcertSchedule.create(concert, LocalDate.now().plusDays(14), LocalTime.of(19, 0), 48);
        schedule.prepare(schedule.getScheduleDate(), schedule.getStartTime(), LocalDateTime.now().minusDays(1), schedule.startsAt(), 48);
        schedules.save(schedule);
        for (int row = 1; row <= 6; row++) {
            for (int col = 1; col <= 8; col++) seats.save(Seat.create(schedule, "A", row, col, 15000));
        }
    }
}
