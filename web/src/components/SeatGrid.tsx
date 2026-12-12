import { currency, seatLabel } from "../lib/format";
import type { Seat } from "../lib/contracts";

type SeatGridProps = {
  seats: Seat[];
  selectedIds: number[];
  onChange: (selectedIds: number[]) => void;
  maxSelection?: number;
  disabled?: boolean;
};

export function SeatGrid({
  seats,
  selectedIds,
  onChange,
  maxSelection = 4,
  disabled = false,
}: SeatGridProps) {
  const sections = [...groupBy(seats, (seat) => seat.section).entries()].sort(
    ([, a], [, b]) => (b[0]?.price ?? 0) - (a[0]?.price ?? 0),
  );

  const toggle = (seat: Seat) => {
    if (disabled || seat.status !== "AVAILABLE") return;
    if (selectedIds.includes(seat.id)) {
      onChange(selectedIds.filter((id) => id !== seat.id));
      return;
    }
    if (selectedIds.length < maxSelection) onChange([...selectedIds, seat.id]);
  };

  return (
    <div className="seat-workspace" aria-busy={disabled}>
      <div className="stage" aria-label="무대 위치">
        STAGE
      </div>
      <div className="seat-zones">
        {sections.map(([section, sectionSeats], sectionIndex) => {
          const rows = groupBy(sectionSeats, (seat) => seat.rowNumber);
          const left = sectionSeats.filter((seat) => seat.status === "AVAILABLE").length;
          const gradeTier = `grade-${Math.min(sectionIndex, 2)}`;
          return (
            <section className="seat-section" key={section} aria-labelledby={`section-${section}`}>
              <div className="seat-section-heading">
                <h2 id={`section-${section}`}>{section} 구역</h2>
                <span className="seat-section-left">
                  {left > 0 ? `${left}석 남음` : "매진"}
                </span>
                <span className="seat-section-price">{currency(sectionSeats[0]?.price ?? 0)}</span>
              </div>
              <div className="seat-rows">
                {[...rows.entries()].map(([row, rowSeats]) => (
                  <div className="seat-row" key={row}>
                    <span className="row-label">{row}</span>
                    <div className="seat-buttons">
                      {rowSeats.map((seat, index) => {
                        const selected = selectedIds.includes(seat.id);
                        const unavailable = seat.status !== "AVAILABLE";
                        const stateLabel = disabled && !unavailable
                          ? "좌석 상태 확인 중"
                          : selected
                            ? "선택됨"
                            : seat.status === "AVAILABLE"
                              ? "선택 가능"
                              : seat.status === "HELD"
                                ? "다른 사용자가 선택 중"
                                : "예매 완료";
                        const aisle = index > 0 && index === Math.floor(rowSeats.length / 2);
                        return (
                          <button
                            key={seat.id}
                            type="button"
                            className={`seat ${gradeTier} ${selected ? "selected" : ""} ${unavailable ? "unavailable" : ""} ${disabled ? "refreshing" : ""} ${aisle ? "after-aisle" : ""}`}
                            disabled={unavailable || disabled}
                            aria-pressed={selected}
                            aria-label={`${seatLabel(seat)}, ${currency(seat.price)}, ${stateLabel}`}
                            onClick={() => toggle(seat)}
                          >
                            {selected ? "✓" : seat.seatNumber}
                          </button>
                        );
                      })}
                    </div>
                    <span className="row-label row-label-right" aria-hidden="true">{row}</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <div className="seat-legend" aria-label="좌석 상태 안내">
        {sections.map(([section], idx) => (
          <span key={section}>
            <i className={`legend-dot grade-${Math.min(idx, 2)}`} />
            {section}석
          </span>
        ))}
        <span><i className="legend-dot selected" />선택 좌석</span>
        <span><i className="legend-dot unavailable" />선택 불가</span>
      </div>
    </div>
  );
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  items.forEach((item) => {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  return groups;
}
