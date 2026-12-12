import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { ErrorState, LoadingState } from "../components/AsyncState";
import { SeatGrid } from "../components/SeatGrid";
import { ApiError, apiFetch } from "../lib/api";
import { currency, seatLabel } from "../lib/format";
import { reservationSummarySchema, seatListSchema } from "../lib/contracts";
import {
  clearIdempotencyKey,
  clearQueueToken,
  idempotencyKey,
  readQueueToken,
} from "../lib/session";

const queueEnabled = import.meta.env.VITE_QUEUE_ENABLED === "true";

export function SeatsPage() {
  const { scheduleId = "" } = useParams();
  const schedule = Number(scheduleId);
  const [search] = useSearchParams();
  const concertId = Number(search.get("concert"));
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const queueToken = Number.isFinite(schedule) ? readQueueToken(schedule) : null;

  const seats = useQuery({
    queryKey: ["seats", concertId, schedule],
    queryFn: () =>
      apiFetch(`/api/concerts/${concertId}/schedules/${schedule}/seats`, {
        token: session?.token,
        schema: seatListSchema,
      }),
    enabled: Boolean(session && (!queueEnabled || queueToken) && Number.isFinite(concertId)),
    refetchInterval: 5000,
  });

  const selected = useMemo(
    () => seats.data?.filter((seat) => selectedIds.includes(seat.id)) ?? [],
    [seats.data, selectedIds],
  );
  const total = selected.reduce((sum, seat) => sum + seat.price, 0);

  const grades = useMemo(() => {
    const map = new Map<string, { section: string; price: number; available: number }>();
    for (const seat of seats.data ?? []) {
      const existing = map.get(seat.section) ?? { section: seat.section, price: seat.price, available: 0 };
      if (seat.status === "AVAILABLE") existing.available += 1;
      map.set(seat.section, existing);
    }
    return [...map.values()].sort((a, b) => b.price - a.price);
  }, [seats.data]);

  const reserve = useMutation({
    mutationFn: async () => {
      if (!session || (queueEnabled && !queueToken)) throw new Error("입장 정보가 만료되었습니다.");
      const fingerprint = `${schedule}:${[...selectedIds].sort((a, b) => a - b).join("-")}`;
      return apiFetch("/api/reservations", {
        method: "POST",
        token: session.token,
        headers: { "Idempotency-Key": idempotencyKey(`reservation.${fingerprint}`) },
        body: { scheduleId: schedule, seatIds: selectedIds, queueToken: queueEnabled ? queueToken?.token : undefined },
        schema: reservationSummarySchema,
      });
    },
    onSuccess: (reservation) => {
      setLeaving(true);
      clearQueueToken(schedule);
      clearIdempotencyKey(`reservation.${schedule}:${[...selectedIds].sort((a, b) => a - b).join("-")}`);
      navigate(`/reservations/${reservation.id}`);
    },
    onError: async (error) => {
      if (error instanceof ApiError && [400, 401, 403].includes(error.status)) {
        clearQueueToken(schedule);
      }
      setSelectedIds([]);
      setRecovering(true);
      try {
        await queryClient.refetchQueries({
          queryKey: ["seats", concertId, schedule],
          type: "active",
        });
      } finally {
        setRecovering(false);
      }
    },
  });

  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (leaving) return <LoadingState label="예매 상세로 이동하는 중" />;
  if (queueEnabled && !queueToken) return <Navigate to={`/queue/${schedule}${Number.isFinite(concertId) ? `?concert=${concertId}` : ""}`} replace />;
  if (seats.isLoading) return <LoadingState label="좌석 상태를 확인하는 중" />;
  if (seats.isError || !seats.data) return <ErrorState>좌석 정보를 불러오지 못했습니다.</ErrorState>;

  return (
    <main id="main-content" className="seats-page">
      <section className="seat-map-pane">
        <header className="seat-page-heading">
          <Link className="back-link" to={`/concerts/${concertId}`}>
            <ArrowLeft size={16} aria-hidden="true" /> 일정 다시 선택
          </Link>
          <span className="seat-limit-note">1인 최대 4매</span>
        </header>

        <SeatGrid
          seats={seats.data}
          selectedIds={selectedIds}
          onChange={setSelectedIds}
          disabled={recovering}
        />
      </section>

      <aside className="selection-bar" aria-live="polite">
        <div className="selection-head">
          <h1>좌석 선택</h1>
          <p>구역과 좌석을 클릭해 선택하세요.</p>
        </div>

        <section className="selection-grades" aria-label="좌석 등급 및 잔여석">
          <p className="selection-section-title">
            <span>좌석 등급 및 잔여석</span>
            <small>단위: 원</small>
          </p>
          <ul className="grade-list">
            {grades.map((grade, index) => (
              <li key={grade.section}>
                <span className="grade-name">
                  <i className={`grade-dot grade-${Math.min(index, 2)}`} aria-hidden="true" />
                  {grade.section}석
                </span>
                <span className="grade-meta">
                  <strong>{currency(grade.price)}</strong>
                  <span>{grade.available > 0 ? `${grade.available}석` : "매진"}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="selection-picked" aria-label="선택 좌석">
          <p className="selection-section-title">
            <span>선택 좌석</span>
            <small>{selected.length} / 4매</small>
          </p>
          {selected.length === 0 ? (
            <p className="selection-empty">원하는 좌석을 선택하세요.</p>
          ) : (
            <ul className="picked-list">
              {selected.map((seat) => (
                <li key={seat.id}>
                  <div>
                    <strong>{seatLabel(seat)}</strong>
                    <small>{seat.section}석</small>
                  </div>
                  <div className="picked-right">
                    <span>{currency(seat.price)}</span>
                    <button
                      type="button"
                      className="picked-remove"
                      aria-label={`${seatLabel(seat)} 선택 해제`}
                      onClick={() => setSelectedIds((ids) => ids.filter((id) => id !== seat.id))}
                    >
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="selection-footer">
          <div className="selection-total">
            <span>총 결제 금액</span>
            <strong>{currency(total)}</strong>
          </div>
          <button
            className="primary-button full"
            type="button"
            disabled={selected.length === 0 || reserve.isPending || recovering}
            onClick={() => reserve.mutate()}
          >
            {reserve.isPending ? "좌석 확인 중" : "이 좌석으로 예매"}
          </button>
        </div>
      </aside>

      {recovering && (
        <p className="floating-error" role="status">
          최신 좌석 상태를 다시 확인하는 중입니다.
        </p>
      )}
      {reserve.isError && !recovering && (
        <p className="floating-error" role="alert">
          {reserve.error.message} 좌석 상태를 다시 확인했습니다.
        </p>
      )}
    </main>
  );
}
