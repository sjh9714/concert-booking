import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState, type FormEvent } from "react";
import { Link, NavLink, Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { useAuth } from "../auth/useAuth";
import { ErrorState, LoadingState } from "../components/AsyncState";
import { apiFetch } from "../lib/api";
import { concertDate, currency, dateTime, seatLabel } from "../lib/format";
import { localInput, operationBookingSchema, operationBookingsSchema, operationConcertSchema, type OperationSchedule } from "../lib/operations";

const STATUS = { PENDING: "결제 대기", CONFIRMED: "예매 확정", CANCELLED: "취소됨", EXPIRED: "시간 만료" };

function useOperation() {
  const { session } = useAuth();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: string; body?: unknown }) =>
      apiFetch<{ id: number }>(`/api/admin${path}`, { token: session?.token, method, body }),
    onSuccess: async () => {
      await Promise.all([queries.invalidateQueries({ queryKey: ["operations"] }), queries.invalidateQueries({ queryKey: ["concerts"] }), queries.invalidateQueries({ queryKey: ["concert"] })]);
    },
  });
}

export function OperationsPage() {
  const { session, checking } = useAuth();
  if (checking) return <LoadingState />;
  if (!session) return <Navigate to="/login?next=/manage" replace />;
  if (session.user.role !== "ADMIN") return <ErrorState title="운영자만 접근할 수 있습니다">공연 관람은 공연 목록에서 시작해주세요.</ErrorState>;
  return (
    <main id="main-content" className="operations-page">
      <nav className="operations-nav" aria-label="공연 운영 메뉴">
        <NavLink to="/manage" end>공연 관리</NavLink>
        <NavLink to="/manage/admission">입장 확인</NavLink>
      </nav>
      <Routes>
        <Route index element={<OperationsList />} />
        <Route path="concerts/:id" element={<ConcertEditor />} />
        <Route path="admission" element={<AdmissionPage />} />
        <Route path="*" element={<Navigate to="/manage" replace />} />
      </Routes>
    </main>
  );
}

function OperationsList() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const action = useOperation();
  const shows = useQuery({ queryKey: ["operations", "concerts"], queryFn: () => apiFetch("/api/admin/concerts", { token: session?.token, schema: z.array(operationConcertSchema) }) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    action.mutate({ path: "/concerts", body: data }, { onSuccess: (show) => navigate(`/manage/concerts/${show.id}`) });
  };
  return (
    <>
      <header className="operations-heading">
        <div>
          <h1>공연 운영</h1>
          <p>공연을 준비하고 공개한 뒤 회차별 예약과 입장을 관리합니다.</p>
        </div>
      </header>
      <section className="operations-section" aria-labelledby="shows-title">
        <h2 id="shows-title">관리 중인 공연</h2>
        {shows.isPending ? (
          <LoadingState />
        ) : shows.isError ? (
          <p role="alert">공연을 불러오지 못했습니다. <button onClick={() => void shows.refetch()}>다시 시도</button></p>
        ) : shows.data.length === 0 ? (
          <p>아직 등록한 공연이 없습니다.</p>
        ) : (
          <ul className="operations-list">
            {shows.data.map((show) => (
              <li key={show.id}>
                <Link to={`/manage/concerts/${show.id}`}>
                  <strong>{show.title}</strong>
                  <span>{show.status === "DRAFT" ? "준비 중" : "공개 중"} · {show.schedules.length}회차</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="operations-section" aria-labelledby="new-title">
        <h2 id="new-title">새 공연 준비</h2>
        <form className="operations-form" onSubmit={submit}>
          <label>공연 이름<input name="title" required maxLength={255} /></label>
          <label>아티스트<input name="artist" required maxLength={255} /></label>
          <label>공연 장소<input name="venue" required maxLength={255} /></label>
          <label className="full-width">공연 소개<textarea name="description" maxLength={10000} rows={4} /></label>
          <button className="primary-button" disabled={action.isPending}>공연 초안 만들기</button>
          {action.isError && <p role="alert" className="form-error">{action.error.message}</p>}
        </form>
      </section>
    </>
  );
}

function ConcertEditor() {
  const { id } = useParams();
  const { session } = useAuth();
  const action = useOperation();
  const [editing, setEditing] = useState<OperationSchedule | undefined>();
  const [confirmed, setConfirmed] = useState(false);
  const [selectedSchedule, setSelectedSchedule] = useState<number | null>(null);
  const [expandedLayout, setExpandedLayout] = useState<number | null>(null);
  const show = useQuery({ queryKey: ["operations", "concert", id], queryFn: () => apiFetch(`/api/admin/concerts/${id}`, { token: session?.token, schema: operationConcertSchema }) });
  if (show.isPending) return <LoadingState />;
  if (show.isError) return <ErrorState action={<button onClick={() => void show.refetch()}>다시 시도</button>}>{show.error.message}</ErrorState>;
  const data = show.data;
  const draft = data.status === "DRAFT";
  return (
    <>
      <header className="operations-heading">
        <div>
          <div className="operations-title-row">
            <h1>{data.title}</h1>
            <span className={`ops-state-tag ${draft ? "draft" : "open"}`}>{draft ? "준비 중" : "공개 중"}</span>
          </div>
          <p className="operations-sub">{data.artist} · {data.venue}</p>
        </div>
        {!draft && <Link className="secondary-button" to={`/concerts/${id}`}>관객 화면 보기</Link>}
      </header>
      {action.isError && <p role="alert" className="form-error">{action.error.message}</p>}

      <section className="operations-section">
        <div className="operations-sec-head">
          <h2>공연 소개</h2>
        </div>
        <form
          className="operations-form operations-desc-form"
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate({ path: `/concerts/${id}/description`, method: "PATCH", body: Object.fromEntries(new FormData(e.currentTarget)) });
          }}
        >
          <label className="full-width">
            <span className="sr-only">공연 소개 수정</span>
            <textarea key={data.description} name="description" defaultValue={data.description ?? ""} rows={3} maxLength={10000} />
          </label>
          <button className="primary-button compact" disabled={action.isPending}>소개 저장</button>
        </form>
      </section>

      <section className="operations-section">
        <div className="operations-sec-head">
          <h2>회차 목록</h2>
          <span>한국 시간(KST) 기준</span>
        </div>
        {data.schedules.length === 0 ? (
          <p>아래에서 첫 회차를 추가해주세요.</p>
        ) : (
          <div className="schedule-table-wrap">
            <table className="schedule-table">
              <thead>
                <tr>
                  <th>회차 일시 및 판매 기간</th>
                  <th>좌석 · 가격</th>
                  <th>상태</th>
                  <th className="align-right">관리</th>
                </tr>
              </thead>
              <tbody>
                {data.schedules.map((s) => (
                  <Fragment key={s.id}>
                    <tr>
                      <td>
                        <div className="sched-date">{concertDate(s.scheduleDate, s.startTime)}</div>
                        <div className="sched-period">
                          {s.salesOpenAt && dateTime(s.salesOpenAt)} ~ {s.salesCloseAt && dateTime(s.salesCloseAt)}
                        </div>
                      </td>
                      <td>
                        <strong>{s.seats.length}석</strong> · {currency(s.seats[0]?.price ?? 0)}
                      </td>
                      <td>
                        <span className={`ops-state-tag ${s.salesClosed ? "closed" : "open"}`}>
                          {s.salesClosed ? "조기 마감" : "판매 중"}
                        </span>
                      </td>
                      <td className="align-right">
                        <div className="operations-actions inline-end">
                          <button
                            type="button"
                            className="ops-sm-button"
                            aria-expanded={expandedLayout === s.id}
                            onClick={() => setExpandedLayout((cur) => (cur === s.id ? null : s.id))}
                          >
                            좌석 배치 보기
                          </button>
                          {draft ? (
                            <button type="button" className="ops-sm-button" onClick={() => setEditing(s)}>회차 수정</button>
                          ) : (
                            <>
                              <button type="button" className="ops-sm-button" onClick={() => setSelectedSchedule(s.id)}>예약 현황</button>
                              <button
                                type="button"
                                className={`ops-sm-button ${s.salesClosed ? "muted" : "danger"}`}
                                disabled={action.isPending || s.salesClosed}
                                onClick={() => action.mutate({ path: `/concerts/${id}/schedules/${s.id}/close` })}
                              >
                                {s.salesClosed ? "판매 마감됨" : "판매 조기 마감"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expandedLayout === s.id && (
                      <tr className="layout-preview-row">
                        <td colSpan={4}>
                          <div className="layout-preview" aria-label="좌석 배치">
                            <p className="stage">STAGE</p>
                            {[...new Set(s.seats.map((seat) => seat.rowNumber))].map((row) => (
                              <div className="layout-row" key={row}>
                                <span>{row}열</span>
                                {s.seats.filter((seat) => seat.rowNumber === row).map((seat) => (
                                  <span className="layout-seat" key={seat.id}>{seat.seatNumber}</span>
                                ))}
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {draft && (
        <>
          <section className="operations-section">
            <h2>{editing ? "회차 수정" : "회차 추가"}</h2>
            <ScheduleForm key={editing?.id ?? "new"} concertId={Number(id)} current={editing} onDone={() => setEditing(undefined)} />
            {editing && <button className="text-button" onClick={() => setEditing(undefined)}>새 회차 추가로 돌아가기</button>}
          </section>
          <section className="operations-section">
            <h2>공연 공개</h2>
            <label className="publish-confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              공개 후 좌석 배치, 가격, 공연 시간은 변경할 수 없음을 확인했습니다.
            </label>
            <button className="primary-button" disabled={!confirmed || data.schedules.length === 0 || action.isPending} onClick={() => action.mutate({ path: `/concerts/${id}/publish` })}>
              공연 공개
            </button>
          </section>
        </>
      )}
      {selectedSchedule && <BookingList key={selectedSchedule} scheduleId={selectedSchedule} />}
    </>
  );
}

function ScheduleForm({ concertId, current, onDone }: { concertId: number; current?: OperationSchedule; onDone: () => void }) {
  const action = useOperation();
  const [openedAt] = useState(() => Date.now());
  const future = localInput(new Date(openedAt + 14 * 86400000));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = { ...Object.fromEntries(form), rows: Number(form.get("rows")), seatsPerRow: Number(form.get("seatsPerRow")), price: Number(form.get("price")) };
    action.mutate({ path: `/concerts/${concertId}/schedules${current ? `/${current.id}` : ""}`, method: current ? "PUT" : "POST", body }, { onSuccess: onDone });
  };
  return (
    <form className="operations-form" onSubmit={submit}>
      <label>공연 날짜<input name="scheduleDate" type="date" required defaultValue={current?.scheduleDate ?? future.slice(0, 10)} /></label>
      <label>공연 시작 시간<input name="startTime" type="time" required defaultValue={current?.startTime.slice(0, 5) ?? "19:00"} /></label>
      <label>판매 시작<input name="salesOpenAt" type="datetime-local" required defaultValue={current?.salesOpenAt?.slice(0, 16) ?? localInput(new Date(openedAt - 86400000))} /></label>
      <label>판매 마감<input name="salesCloseAt" type="datetime-local" required defaultValue={current?.salesCloseAt?.slice(0, 16) ?? `${future.slice(0, 10)}T18:00`} /></label>
      <label>구역 이름<input name="section" required maxLength={10} defaultValue={current?.seats[0]?.section ?? "A"} /></label>
      <label>좌석 가격 (원)<input name="price" type="number" min={0} max={1000000} required defaultValue={current?.seats[0]?.price ?? 15000} /></label>
      <label>행 수<input name="rows" type="number" min={1} max={30} required defaultValue={current ? Math.max(...current.seats.map((s) => s.rowNumber)) : 6} /></label>
      <label>한 행의 좌석 수<input name="seatsPerRow" type="number" min={1} max={40} required defaultValue={current ? Math.max(...current.seats.map((s) => s.seatNumber)) : 8} /></label>
      <button className="primary-button" disabled={action.isPending}>회차 저장</button>
      {action.isError && <p className="form-error" role="alert">{action.error.message}</p>}
      {action.isSuccess && <p role="status">회차를 저장했습니다.</p>}
    </form>
  );
}

function BookingList({ scheduleId }: { scheduleId: number }) {
  const { session } = useAuth();
  const [page, setPage] = useState(0);
  const bookings = useQuery({ queryKey: ["operations", "bookings", scheduleId, page], queryFn: () => apiFetch(`/api/admin/schedules/${scheduleId}/reservations?page=${page}`, { token: session?.token, schema: operationBookingsSchema }), refetchInterval: 10000 });
  return (
    <section className="operations-section">
      <h2>회차별 예약 현황</h2>
      {bookings.isPending ? (
        <LoadingState />
      ) : bookings.isError ? (
        <p role="alert">{bookings.error.message}</p>
      ) : (
        <>
          <p>전체 {bookings.data.totalElements}건</p>
          <ul className="operations-list">
            {bookings.data.content.map((r) => (
              <li key={r.id}>
                <Link to={`/manage/admission?key=${r.reservationKey}`}>
                  <strong>{r.customer} · {STATUS[r.status]}</strong>
                  <span>{r.seats.map(seatLabel).join(", ")} · {currency(r.totalAmount)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="operations-actions">
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>이전</button>
            <span>{page + 1} / {Math.max(1, bookings.data.totalPages)}</span>
            <button disabled={page + 1 >= bookings.data.totalPages} onClick={() => setPage((p) => p + 1)}>다음</button>
          </div>
        </>
      )}
    </section>
  );
}

function AdmissionPage() {
  const { session } = useAuth();
  const [search, setSearch] = useSearchParams();
  const key = search.get("key") ?? "";
  const action = useOperation();
  const booking = useQuery({ queryKey: ["operations", "admission", key], queryFn: () => apiFetch(`/api/admin/reservations?key=${encodeURIComponent(key)}`, { token: session?.token, schema: operationBookingSchema }), enabled: Boolean(key), retry: false, refetchInterval: 5000 });
  return (
    <>
      <header className="operations-heading">
        <div>
          <h1>입장 확인</h1>
          <p className="operations-sub">관객의 예약번호로 예약과 좌석을 확인한 뒤 좌석별로 입장을 처리하세요.</p>
        </div>
      </header>
      <section className="operations-section">
        <form className="operations-form" onSubmit={(e) => { e.preventDefault(); setSearch({ key: String(new FormData(e.currentTarget).get("key")).trim() }); }}>
          <label className="full-width">예약번호<input name="key" required defaultValue={key} placeholder="예약 화면에 표시된 예약번호" /></label>
          <button className="primary-button compact">예약 조회</button>
        </form>
        {key && booking.isPending && <LoadingState />}
        {booking.isError && <p role="alert" className="form-error">{booking.error.message}</p>}
      </section>
      {booking.data && (
        <section className="operations-section">
          <h2>{booking.data.concertTitle}</h2>
          <p>{concertDate(booking.data.scheduleDate, booking.data.startTime)} · {booking.data.customer} · {STATUS[booking.data.status]}</p>
          <ul className="admission-list">
            {booking.data.seats.map((seat) => (
              <li key={seat.seatId}>
                <strong>{seatLabel(seat)}</strong>
                {seat.admittedAt ? (
                  <span>입장 완료</span>
                ) : (
                  <button className="ops-sm-button" disabled={booking.data.status !== "CONFIRMED" || action.isPending} onClick={() => action.mutate({ path: `/reservations/${booking.data.id}/seats/${seat.seatId}/admit` })}>
                    입장 처리
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {action.isError && <p className="form-error" role="alert">{action.error.message}</p>}
    </>
  );
}
