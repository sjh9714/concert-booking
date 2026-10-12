package com.concert.booking.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;

class ServiceMigrationTest {
    @Test void existingBookingPaymentAndSeatOwnershipSurviveUpgrade() {
        try (var postgres = new PostgreSQLContainer<>("postgres:16-alpine")) {
            postgres.start();
            var source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
            Flyway.configure().dataSource(source).target("7").load().migrate();
            var sql = new JdbcTemplate(source);
            sql.update("insert into users(id,email,password,nickname) values(1,'legacy@example.com','test','기존 관객')");
            sql.update("insert into concerts(id,title,venue,artist) values(1,'기존 공연','홀','팀')");
            sql.update("insert into concert_schedules(id,concert_id,schedule_date,start_time,total_seats,available_seats) values(1,1,current_date+7,'19:00',1,0)");
            sql.update("insert into reservations(id,reservation_key,user_id,schedule_id,status,total_amount) values(1,'00000000-0000-0000-0000-000000000001',1,1,'CONFIRMED',10000)");
            sql.update("insert into seats(id,schedule_id,section,row_number,seat_number,price,status,current_reservation_id) values(1,1,'A',1,1,10000,'RESERVED',1)");
            sql.update("insert into reservation_seats(reservation_id,seat_id) values(1,1)");
            sql.update("insert into payments(payment_key,reservation_id,idempotency_key,amount,status) values('00000000-0000-0000-0000-000000000002',1,'legacy-pay',10000,'COMPLETED')");
            Flyway.configure().dataSource(source).load().migrate();
            assertThat(sql.queryForObject("select status from concerts where id=1", String.class)).isEqualTo("PUBLISHED");
            assertThat(sql.queryForObject("select count(*) from reservations r join reservation_seats rs on rs.reservation_id=r.id join seats s on rs.seat_id=s.id join payments p on p.reservation_id=r.id where r.status='CONFIRMED' and s.current_reservation_id=r.id and s.status='RESERVED' and p.status='COMPLETED' and rs.admitted_at is null", Integer.class)).isEqualTo(1);
            assertThat(sql.queryForObject("select count(*) from concert_schedules where sales_open_at is null and sales_close_at is null and sales_closed=false", Integer.class)).isEqualTo(1);
        }
    }
}
