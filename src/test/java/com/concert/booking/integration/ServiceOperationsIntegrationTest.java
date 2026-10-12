package com.concert.booking.integration;

import com.concert.booking.config.ServicePostgresConfig;
import com.concert.booking.domain.User;
import com.concert.booking.repository.UserRepository;
import com.concert.booking.service.auth.CustomUserDetails;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles({"test", "service"})
@AutoConfigureMockMvc
@Import(ServicePostgresConfig.class)
class ServiceOperationsIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired JdbcTemplate jdbc;
    User admin;
    User audience;

    @BeforeEach void accounts() {
        admin = users.save(User.createAdmin(UUID.randomUUID() + "@example.com", "unused", "운영자"));
        audience = users.save(User.create(UUID.randomUUID() + "@example.com", "unused", "관객"));
    }

    JsonNode call(User who, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        if (who != null) request.with(user(new CustomUserDetails(who)));
        if (body != null) request.contentType("application/json").content(json.writeValueAsBytes(body));
        String text = mvc.perform(request).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return text.isBlank() ? json.nullNode() : json.readTree(text);
    }

    record Show(long concert, long schedule, long seat) {}

    Map<String, Object> scheduleBody() {
        return Map.of("scheduleDate", LocalDate.now().plusDays(7).toString(), "startTime", "19:00",
                "salesOpenAt", LocalDateTime.now().minusHours(1).toString(),
                "salesCloseAt", LocalDateTime.now().plusDays(6).toString(),
                "rows", 2, "seatsPerRow", 3, "price", 10000, "section", "A");
    }

    Show show(boolean publish) throws Exception {
        long id = call(admin, post("/api/admin/concerts"), Map.of("title", "작은 공연", "artist", "팀", "venue", "소극장", "description", "테스트 공연"), 201).path("id").asLong();
        long schedule = call(admin, post("/api/admin/concerts/{id}/schedules", id), scheduleBody(), 201).path("id").asLong();
        if (publish) call(admin, post("/api/admin/concerts/{id}/publish", id), null, 200);
        long seat = jdbc.queryForObject("select min(id) from seats where schedule_id = ?", Long.class, schedule);
        return new Show(id, schedule, seat);
    }

    long reserve(Show show) throws Exception {
        return call(audience, post("/api/reservations").header("Idempotency-Key", UUID.randomUUID()),
                Map.of("scheduleId", show.schedule(), "seatIds", new long[]{show.seat()}), 201).path("id").asLong();
    }
    long paid(Show show) throws Exception {
        long id = reserve(show);
        call(audience, post("/api/payments").header("Idempotency-Key", "test-pay-" + id), Map.of("reservationId", id), 201);
        return id;
    }

    @Test void reservationResponseCarriesServerClockCancellationPolicyAndAdmission() throws Exception {
        var show = show(true);
        long id = paid(show);
        var detail = call(audience, get("/api/reservations/{id}", id), null, 200);
        assertThat(detail.path("serverTime").asText()).isNotBlank();
        assertThat(detail.path("canCancel").asBoolean()).isTrue();
        assertThat(detail.path("paymentStatus").asText()).isEqualTo("COMPLETED");
        call(admin, post("/api/admin/reservations/{id}/seats/{seat}/admit", id, show.seat()), null, 200);
        detail = call(audience, get("/api/reservations/{id}", id), null, 200);
        assertThat(detail.path("canCancel").asBoolean()).isFalse();
        assertThat(detail.path("admissions").get(0).path("admittedAt").asText()).isNotBlank();
    }

    @Test void scheduleResponseExplainsClosedSalesAndIdentityRole() throws Exception {
        var show = show(true);
        var schedules = call(null, get("/api/concerts/{id}/schedules", show.concert()), null, 200);
        assertThat(schedules.get(0).path("bookingStatus").asText()).isEqualTo("OPEN");
        call(admin, post("/api/admin/concerts/{id}/schedules/{schedule}/close", show.concert(), show.schedule()), null, 200);
        schedules = call(null, get("/api/concerts/{id}/schedules", show.concert()), null, 200);
        assertThat(schedules.get(0).path("bookingStatus").asText()).isEqualTo("CLOSED");
        assertThat(call(admin, get("/api/users/me"), null, 200).path("role").asText()).isEqualTo("ADMIN");
    }

    @Test void invalidOperatorInputReturnsClientErrorAndLeavesDraftUnchanged() throws Exception {
        call(admin, get("/api/admin/reservations").param("key", "not-a-reservation-number"), null, 400);
        call(admin, post("/api/admin/concerts").contentType("application/json").content("{bad-json"), null, 400);
        var show = show(false);
        var invalid = new java.util.HashMap<>(scheduleBody());
        invalid.put("salesCloseAt", LocalDateTime.now().minusDays(2).toString());
        call(admin, put("/api/admin/concerts/{id}/schedules/{schedule}", show.concert(), show.schedule()), invalid, 400);
        assertThat(jdbc.queryForObject("select count(*) from seats where schedule_id = ?", Integer.class, show.schedule())).isEqualTo(6);
        invalid.put("rows", 0);
        call(admin, post("/api/admin/concerts/{id}/schedules", show.concert()), invalid, 400);
    }

    @Test void bookingOwnershipStartTimeAndRefundReplayAreEnforced() throws Exception {
        var show = show(true);
        long id = paid(show);
        call(admin, get("/api/reservations/{id}", id), null, 403);
        call(admin, delete("/api/reservations/{id}", id), null, 403);
        call(admin, post("/api/admin/reservations/{id}/seats/{seat}/admit", id, show.seat() + 1), null, 404);
        jdbc.update("update concert_schedules set schedule_date = ?, start_time = '00:00:00' where id = ?", LocalDate.now().minusDays(1), show.schedule());
        call(audience, delete("/api/reservations/{id}", id), null, 409);
        jdbc.update("update concert_schedules set schedule_date = ? where id = ?", LocalDate.now().plusDays(7), show.schedule());
        call(audience, delete("/api/reservations/{id}", id), null, 204);
        var replay = call(audience, post("/api/payments").header("Idempotency-Key", "test-pay-" + id), Map.of("reservationId", id), 201);
        assertThat(replay.path("status").asText()).isEqualTo("REFUNDED");
        assertThat(jdbc.queryForObject("select count(*) from payments where reservation_id = ?", Integer.class, id)).isEqualTo(1);
    }

    @Test void operatorCanPreparePreviewPublishAndCloseSales() throws Exception {
        var show = show(false);
        assertThat(call(admin, get("/api/admin/concerts/{id}", show.concert()), null, 200).path("status").asText()).isEqualTo("DRAFT");
        call(null, get("/api/concerts/{id}", show.concert()), null, 404);
        call(null, get("/api/concerts/{id}/schedules", show.concert()), null, 404);
        call(audience, post("/api/reservations").header("Idempotency-Key", "draft"), Map.of("scheduleId", show.schedule(), "seatIds", new long[]{show.seat()}), 409);
        call(admin, post("/api/admin/concerts/{id}/publish", show.concert()), null, 200);
        assertThat(call(null, get("/api/concerts/{id}/schedules/{schedule}/seats", show.concert(), show.schedule()), null, 200)).hasSize(6);
        call(admin, put("/api/admin/concerts/{id}/schedules/{schedule}", show.concert(), show.schedule()), scheduleBody(), 409);
        call(admin, patch("/api/admin/concerts/{id}/description", show.concert()), Map.of("description", "공지 수정"), 200);
        call(admin, post("/api/admin/concerts/{id}/schedules/{schedule}/close", show.concert(), show.schedule()), null, 200);
        call(audience, post("/api/reservations").header("Idempotency-Key", "closed"), Map.of("scheduleId", show.schedule(), "seatIds", new long[]{show.seat()}), 409);
    }

    @Test void audienceCannotOperateAndUnpublishedShowCannotLeakThroughSeatRoute() throws Exception {
        call(audience, post("/api/admin/concerts"), Map.of(), 403);
        var show = show(false);
        call(null, get("/api/concerts/{id}/schedules/{schedule}/seats", show.concert(), show.schedule()), null, 404);
        call(audience, get("/api/admin/concerts/{id}", show.concert()), null, 403);
    }

    @Test void confirmedCancellationRefundsTestPaymentAndReleasesOwnedSeatsAtomically() throws Exception {
        var show = show(true);
        long id = paid(show);
        call(audience, delete("/api/reservations/{id}", id), null, 204);
        call(audience, delete("/api/reservations/{id}", id), null, 204);
        assertThat(jdbc.queryForObject("select status from reservations where id = ?", String.class, id)).isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("select status from payments where reservation_id = ?", String.class, id)).isEqualTo("REFUNDED");
        assertThat(jdbc.queryForObject("select status from seats where id = ?", String.class, show.seat())).isEqualTo("AVAILABLE");
        long next = reserve(show);
        call(audience, delete("/api/reservations/{id}", id), null, 204);
        assertThat(jdbc.queryForObject("select current_reservation_id from seats where id = ?", Long.class, show.seat())).isEqualTo(next);
    }

    @Test void admissionIsIdempotentAndPreventsCancellation() throws Exception {
        var show = show(true);
        long id = paid(show);
        String path = "/api/admin/reservations/" + id + "/seats/" + show.seat() + "/admit";
        call(audience, post(path), null, 403);
        var first = call(admin, post(path), null, 200);
        var repeat = call(admin, post(path), null, 200);
        assertThat(first.path("admittedAt").asText()).isNotBlank().isEqualTo(repeat.path("admittedAt").asText());
        call(audience, delete("/api/reservations/{id}", id), null, 409);
        assertThat(jdbc.queryForObject("select status from reservations where id = ?", String.class, id)).isEqualTo("CONFIRMED");
    }

    @Test void admissionAndCancellationHaveOnlyOneSuccessfulOutcome() throws Exception {
        var show = show(true);
        long id = paid(show);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var cancel = pool.submit(() -> { start.await(); return mvc.perform(delete("/api/reservations/{id}", id).with(user(new CustomUserDetails(audience)))).andReturn().getResponse().getStatus(); });
            var admit = pool.submit(() -> { start.await(); return mvc.perform(post("/api/admin/reservations/{id}/seats/{seat}/admit", id, show.seat()).with(user(new CustomUserDetails(admin)))).andReturn().getResponse().getStatus(); });
            start.countDown();
            int cancellation = cancel.get(15, TimeUnit.SECONDS);
            int admission = admit.get(15, TimeUnit.SECONDS);
            assertThat((cancellation == 204 && admission == 409) || (cancellation == 409 && admission == 200)).isTrue();
        }
    }

    @Test void salesWindowIsValidatedAndFutureOpeningRejectsReservation() throws Exception {
        var show = show(false);
        var schedule = new java.util.HashMap<>(scheduleBody());
        schedule.put("salesOpenAt", LocalDateTime.now().plusDays(2).toString());
        call(admin, put("/api/admin/concerts/{id}/schedules/{schedule}", show.concert(), show.schedule()), schedule, 200);
        call(admin, post("/api/admin/concerts/{id}/publish", show.concert()), null, 200);
        long seat = jdbc.queryForObject("select min(id) from seats where schedule_id = ?", Long.class, show.schedule());
        call(audience, post("/api/reservations").header("Idempotency-Key", "future"), Map.of("scheduleId", show.schedule(), "seatIds", new long[]{seat}), 409);
    }
}
