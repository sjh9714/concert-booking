/** Local HTTP workload. Never writes account tokens or operator passwords to evidence. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
process.loadEnvFile(process.env.BENCH_ENV ?? '.env.service');
const base = process.env.BENCH_API_URL ?? 'http://localhost:18082';
const db = process.env.BENCH_DB_CONTAINER ?? 'concert-v1-postgres-1';
const output = process.env.BENCH_OUTPUT ?? `artifacts/service-measure-${Date.now()}`;
if (existsSync(`${output}/environment.json`)) throw new Error('Evidence already exists; choose a new BENCH_OUTPUT directory.');
const pg = query => execFileSync('docker', ['exec', db, 'psql', '-U', 'concert', '-d', 'concert', '-At', '-c', query], { encoding: 'utf8' }).trim();
mkdirSync(output, { recursive: true });
pg('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
const metadata = { date: new Date().toISOString(), revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), patch: execFileSync('git', ['diff', '--stat'], { encoding: 'utf8' }).trim(), node: process.version, machine: { platform: platform(), arch: arch(), cpu: cpus()[0].model, cores: cpus().length, memory: totalmem() }, postgres: pg('SELECT version()'), workload: '4 published shows, one 48-seat schedule each, 12 users; each worker reads show + seats, holds one of 8 shared seats, pays every fourth successful iteration, cancels; closed loop, no think time', stages: [1, 4, 12], iterationsPerWorker: 100, repetitions: 3, warmup: 'same workload, run 0 excluded', queryStats: 'per measured run; includes application SQL, excludes setup; pg_stat_activity sampled about every 100ms; short lock waits may be missed' };
metadata.containerRuntime = {
  docker: execFileSync('docker', ['info', '--format', '{{.ServerVersion}}; CPUs={{.NCPU}}; Memory={{.MemTotal}}'], { encoding: 'utf8' }).trim(),
  appImage: execFileSync('docker', ['inspect', db.replace('-postgres-', '-app-'), '--format', '{{.Image}}'], { encoding: 'utf8' }).trim(),
  java: execFileSync('docker', ['exec', db.replace('-postgres-', '-app-'), 'java', '--version'], { encoding: 'utf8' }).trim(),
};
writeFileSync(`${output}/environment.json`, JSON.stringify(metadata, null, 2));
async function http(path, user, data, method = data === undefined ? 'GET' : 'POST', key) {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(10000) });
  return { status: response.status, body: await response.json().catch(() => null) };
}
async function required(path, user, data, method, key) { const r = await http(path, user, data, method, key); if (r.status >= 300) throw new Error(`setup ${path}: ${r.status}`); return r.body; }
function sampleLocks() {
  const values = []; let timer; let active = true;
  const sample = () => {
    const child = spawn('docker', ['exec', db, 'psql', '-U', 'concert', '-d', 'concert', '-At', '-c', "select json_build_object('at',clock_timestamp(),'active',count(*) filter(where state='active'),'lockWaiters',count(*) filter(where wait_event_type='Lock')) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()"]);
    let result = ''; child.stdout.on('data', b => result += b);
    child.on('close', code => { if (code === 0) try { values.push(JSON.parse(result)); } catch {} if (active) timer = setTimeout(sample, 100); });
  }; sample(); return () => { active = false; clearTimeout(timer); return values; };
}
const admin = await required('/api/auth/login', null, { email: process.env.DEMO_OPERATOR_EMAIL, password: process.env.DEMO_OPERATOR_PASSWORD });
for (let run = 0; run <= 3; run++) {
  const users = [], shows = [], rows = [], stageDurations = [];
  for (let i = 0; i < 12; i++) {
    const credentials = { email: `${crypto.randomUUID()}@example.com`, password: 'LocalMeasure123!', nickname: `측정 관객 ${i}` };
    await required('/api/auth/signup', null, credentials);
    users.push(await required('/api/auth/login', null, credentials));
  }
  for (let i = 0; i < 4; i++) {
    const concert = await required('/api/admin/concerts', admin, { title: `측정 공연 ${run}-${i}`, artist: '측정팀', venue: '작은 홀', description: '로컬 혼합 부하 측정용 공연' });
    const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const schedule = await required(`/api/admin/concerts/${concert.id}/schedules`, admin, { scheduleDate: date(7), startTime: '19:00', salesOpenAt: date(-1) + 'T00:00:00', salesCloseAt: date(6) + 'T23:00:00', rows: 6, seatsPerRow: 8, price: 15000, section: 'A' });
    await required(`/api/admin/concerts/${concert.id}/publish`, admin, {}, 'POST');
    shows.push({ id: concert.id, schedule: schedule.id, seats: schedule.seats.map(s => s.id) });
  }
  const counts = JSON.parse(pg("select json_build_object('concerts',(select count(*) from concerts),'seats',(select count(*) from seats),'reservations',(select count(*) from reservations))"));
  pg('SELECT pg_stat_statements_reset()'); const stop = sampleLocks();
  for (const concurrency of metadata.stages) {
    const started = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
      const user = users[worker], show = shows[worker % 4];
      async function timed(operation, path, data, method, key) {
        const t = performance.now(); let r;
        try { r = await http(path, user, data, method, key); } catch { r = { status: 0 }; }
        rows.push({ run, concurrency, worker, operation, status: r.status, outcome: r.status >= 200 && r.status < 300 ? 'success' : [409, 410, 429].includes(r.status) ? 'business_rejection' : 'system_error', durationMs: performance.now() - t });
        return r;
      }
      for (let i = 0; i < metadata.iterationsPerWorker; i++) {
        await timed('show_http', `/api/concerts/${show.id}`);
        await timed('seats_http', `/api/concerts/${show.id}/schedules/${show.schedule}/seats`);
        const held = await timed('hold_http', '/api/reservations', { scheduleId: show.schedule, seatIds: [show.seats[(i + worker) % 8]] }, 'POST', crypto.randomUUID());
        if (held.status === 201) {
          if (i % 4 === 0) await timed('payment_http', '/api/payments', { reservationId: held.body.id }, 'POST', crypto.randomUUID());
          await timed('cancel_http', `/api/reservations/${held.body.id}`, undefined, 'DELETE');
        }
      }
    }));
    const stage = { run, concurrency, elapsedMs: performance.now() - started, requests: rows.filter(r => r.concurrency === concurrency).length };
      stageDurations.push(stage); console.log(JSON.stringify(stage));
  }
  const locks = stop();
  const queries = pg("select coalesce(json_agg(t),'[]') from (select query,calls,rows,total_exec_time,mean_exec_time,shared_blks_hit,shared_blks_read from pg_stat_statements where dbid=(select oid from pg_database where datname=current_database()) and query not like '%pg_stat_%' order by total_exec_time desc limit 30)t");
  const unresolved = pg(`select count(*) from reservations where schedule_id in (${shows.map(s => s.schedule).join(',')}) and status <> 'CANCELLED'`);
  writeFileSync(`${output}/run-${run}.json`, JSON.stringify({ countsBefore: counts, unresolvedReservations: Number(unresolved), samples: rows, stageDurations, lockSamples: locks, queries: JSON.parse(queries) }, null, 2));
}
