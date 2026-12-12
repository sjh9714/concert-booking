import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { ErrorState, LoadingState } from "../components/AsyncState";
import { Poster } from "../components/Poster";
import { apiFetch } from "../lib/api";
import { concertDate, countdown, countdownLabel, currency, dateTime, seatLabel } from "../lib/format";
import { paymentSchema, reservationDetailSchema } from "../lib/contracts";
import { clearIdempotencyKey, idempotencyKey } from "../lib/session";

const STATUS_COPY = {
  PENDING: "결제 대기",
  CONFIRMED: "예매 확정",
  CANCELLED: "취소됨",
  EXPIRED: "시간 만료",
} as const;

export function ReservationPage() {
  const { reservationId = "" } = useParams();
  const id = Number(reservationId);
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [remaining, setRemaining] = useState(0);

  const reservation = useQuery({
    queryKey: ["reservation", id],
    queryFn: () =>
      apiFetch(`/api/reservations/${id}`, {
        token: session?.token,
        schema: reservationDetailSchema,
      }),
    enabled: Boolean(session && Number.isFinite(id)),
    refetchInterval: (query) =>
      ["PENDING", "CONFIRMED"].includes(query.state.data?.status ?? "") ? 5000 : false,
  });

  useEffect(() => {
    const tick = () => {
      const data = reservation.data;
      setRemaining(data?.serverTime && data.expiresAt
        ? Math.max(0, Math.floor((Date.parse(data.expiresAt) - Date.parse(data.serverTime) - (Date.now() - reservation.dataUpdatedAt)) / 1000))
        : countdown(data?.expiresAt ?? null));
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [reservation.data, reservation.dataUpdatedAt]);

  const paymentScope = `payment.${id}`;
  const pay = useMutation({
    mutationFn: () =>
      apiFetch("/api/payments", {
        method: "POST",
        token: session?.token,
        headers: { "Idempotency-Key": idempotencyKey(paymentScope) },
        body: { reservationId: id },
        schema: paymentSchema,
      }),
    onSuccess: () => {
      clearIdempotencyKey(paymentScope);
      void queryClient.invalidateQueries({ queryKey: ["reservation", id] });
      void queryClient.invalidateQueries({ queryKey: ["reservations"] });
      void queryClient.invalidateQueries({ queryKey: ["seats"] });
      void queryClient.invalidateQueries({ queryKey: ["concert"] });
      void queryClient.invalidateQueries({ queryKey: ["concerts"] });
    },
  });

  const cancel = useMutation({
    mutationFn: () =>
      apiFetch(`/api/reservations/${id}`, {
        method: "DELETE",
        token: session?.token,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["reservation", id] });
      void queryClient.invalidateQueries({ queryKey: ["reservations"] });
      void queryClient.invalidateQueries({ queryKey: ["seats"] });
      void queryClient.invalidateQueries({ queryKey: ["concert"] });
      void queryClient.invalidateQueries({ queryKey: ["concerts"] });
    },
  });

  const seats = useMemo(
    () => reservation.data?.seats.map(seatLabel).join(", ") ?? "",
    [reservation.data?.seats],
  );

  if (!session) return <Navigate to={`/login?next=/reservations/${id}`} replace />;
  if (reservation.isLoading) return <LoadingState label="예매 상태를 확인하는 중" />;
  if (reservation.isError || !reservation.data) return <ErrorState>예매 정보를 찾지 못했습니다.</ErrorState>;

  const data = reservation.data;
  const pending = data.status === "PENDING";
  const expiredLocally = pending && remaining === 0;

  return (
    <main id="main-content" className="reservation-page">
      <p className="reservation-crumb">내 예매 / 예매 상세</p>
      <header className={`reservation-status ${data.status.toLowerCase()}`}>
        <div className="reservation-status-main">
          <div className="reservation-status-heading">
            {data.status === "CONFIRMED" ? (
              <Check className="status-icon confirmed" size={22} aria-hidden="true" />
            ) : (
              <Clock3 className="status-icon" size={20} aria-hidden="true" />
            )}
            <h1>{STATUS_COPY[data.status]}</h1>
          </div>
          {data.status === "CONFIRMED" && (
            <p className="reservation-status-sub">공연 당일 입장 시 예매번호를 제시해 주세요.</p>
          )}
        </div>
        {pending ? (
          <p className="hold-countdown">
            <span>남은 결제 시간</span>
            <strong>{countdownLabel(remaining)}</strong>
          </p>
        ) : (
          <div className="reservation-code-box">
            <span>예매번호</span>
            <strong className="reservation-key" data-testid="reservation-key">{data.reservationKey}</strong>
          </div>
        )}
      </header>

      <section className="reservation-detail" aria-labelledby="reservation-detail-title">
        <div className="ticket-face">
          <div className="ticket-thumb">
            <Poster title={data.concertTitle ?? ""} />
          </div>
          <div className="ticket-show-meta">
            <h2 id="reservation-detail-title">{data.concertTitle}</h2>
            <dl className="ticket-meta-dl">
              <div><dt>공연장</dt><dd>{data.venue}</dd></div>
              {data.scheduleDate && (
                <div><dt>관람일시</dt><dd>{concertDate(data.scheduleDate, data.startTime)}</dd></div>
              )}
              {session.user.nickname && (
                <div><dt>예매자</dt><dd>{session.user.nickname}</dd></div>
              )}
            </dl>
          </div>
        </div>
      </section>

      <section className="reservation-specs" aria-label="예매 정보">
        <table className="spec-table">
          <tbody>
            {pending && (
              <tr>
                <th>예매번호</th>
                <td className="reservation-key mono" data-testid="reservation-key">{data.reservationKey}</td>
              </tr>
            )}
            <tr>
              <th>선택 좌석</th>
              <td>
                {data.status === "CONFIRMED" && data.admissions.length > 0 ? (
                  <span className="seat-admission-inline">
                    {data.admissions.map((seat) => (
                      <span key={seat.seatId} className="seat-admission-item">
                        {seatLabel(seat)}
                        <span className={`admit-state ${seat.admittedAt ? "done" : ""}`}>
                          {seat.admittedAt ? `입장 완료 (${dateTime(seat.admittedAt)})` : "입장 전"}
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  seats
                )}
              </td>
            </tr>
            <tr>
              <th>예매 일시</th>
              <td>{dateTime(data.createdAt)}</td>
            </tr>
            <tr>
              <th>결제 금액</th>
              <td className="spec-price">{currency(data.totalAmount)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      {pending && !expiredLocally && (
        <section className="demo-payment" aria-labelledby="payment-title">
          <div>
            <h2 id="payment-title">결제하고 좌석 확정</h2>
            <p>테스트 결제입니다. 카드 정보를 받지 않으며 실제로 청구되지 않습니다.</p>
          </div>
          <button className="primary-button" type="button" disabled={pay.isPending} onClick={() => pay.mutate()}>
            {pay.isPending ? "중복 결제 확인 중" : `${currency(data.totalAmount)} 결제하기`}
          </button>
          {pay.isError && <p className="form-error" role="alert">{pay.error.message}</p>}
        </section>
      )}

      {data.paymentStatus === "REFUNDED" && (
        <p className="refund-notice" role="status">테스트 결제 취소가 완료되었습니다. 실제 금전 환불은 발생하지 않습니다.</p>
      )}

      <footer className="reservation-actions">
        <Link className="secondary-button" to="/reservations">내 예매 보기</Link>
        {(data.canCancel ?? pending) && (
          <button className="text-button danger" type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? "취소 중" : "이 예약 취소"}
          </button>
        )}
      </footer>
      {cancel.isError && <p className="form-error" role="alert">{cancel.error.message}</p>}
      {cancel.isSuccess && (
        <p className="form-note" role="status">
          {import.meta.env.VITE_QUEUE_ENABLED === "true"
            ? "취소 요청이 반영되었습니다. 좌석은 곧 목록에 돌아옵니다."
            : "취소되었습니다. 좌석이 반환되었습니다."}
        </p>
      )}
    </main>
  );
}
