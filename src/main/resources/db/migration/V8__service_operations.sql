-- Existing concerts remain readable and keep their schedule and seat identities.
ALTER TABLE concerts ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED';
ALTER TABLE concert_schedules ADD COLUMN sales_open_at TIMESTAMP;
ALTER TABLE concert_schedules ADD COLUMN sales_close_at TIMESTAMP;
ALTER TABLE concert_schedules ADD COLUMN sales_closed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE concert_schedules ADD CONSTRAINT valid_sales_window CHECK
    (sales_open_at IS NULL OR sales_close_at IS NULL OR sales_open_at < sales_close_at);
ALTER TABLE reservation_seats ADD COLUMN admitted_at TIMESTAMP;
ALTER TABLE reservation_seats ADD COLUMN admitted_by BIGINT REFERENCES users(id);
CREATE INDEX idx_reservation_schedule_created ON reservations(schedule_id, created_at DESC);
