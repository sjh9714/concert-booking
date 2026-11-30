"""측정 환경을 기록한다. 스택이 떠 있는 동안 run-story.sh 가 한 번 부른다."""
import json
import platform
import subprocess
import sys
from datetime import datetime, timezone

out, scenario, runs, k6_env = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]


def sh(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True, check=False).stdout.strip()


def limits(name):
    raw = sh("docker", "inspect", name, "--format",
             "{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}} {{.Config.Image}} {{.Image}}")
    nano, mem, image, digest = raw.split()
    return {"cpus": int(nano) / 1e9, "memoryBytes": int(mem), "image": image, "imageId": digest}


containers = {n: limits(f"concert-bench-{n}") for n in ("app", "postgres", "redis", "kafka")}

env = {
    "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "revision": sh("git", "rev-parse", "HEAD"),
    "uncommittedTrackedChanges": sh("git", "status", "--porcelain", "--untracked-files=no"),
    "scenario": scenario,
    "k6Env": k6_env,
    "repetitions": runs,
    "warmup": "같은 시나리오 1회(run-0), 요약에서 제외",
    "machine": {
        "cpu": sh("sysctl", "-n", "machdep.cpu.brand_string"),
        "cores": int(sh("sysctl", "-n", "hw.ncpu")),
        "memoryBytes": int(sh("sysctl", "-n", "hw.memsize")),
        "os": f"{platform.system()} {platform.release()} {platform.machine()}",
    },
    "dockerVm": sh("docker", "info", "--format",
                   "{{.ServerVersion}}; CPUs={{.NCPU}}; Memory={{.MemTotal}}"),
    "containers": containers,
    "java": sh("docker", "exec", "concert-bench-app", "java", "--version").splitlines()[0],
    "postgres": sh("docker", "exec", "concert-bench-postgres", "psql", "-U", "concert",
                   "-d", "concert_booking", "-At", "-c", "select version()"),
    "postgresSettings": dict(
        line.split("|", 1) for line in sh(
            "docker", "exec", "concert-bench-postgres", "psql", "-U", "concert", "-d",
            "concert_booking", "-At", "-c",
            "select name, setting from pg_settings where name in "
            "('max_connections','shared_buffers','synchronous_commit','fsync')").splitlines()),
    "redis": sh("docker", "exec", "concert-bench-redis", "redis-server", "--version"),
    "redisPolicy": sh("docker", "exec", "concert-bench-redis", "redis-cli", "config", "get",
                      "maxmemory-policy").splitlines()[-1],
    "k6": sh("k6", "version"),
    "appSettings": {"hikariMaximumPoolSize": "10 (Spring Boot 기본값)",
                    "tomcatMaxThreads": "200 (Spring Boot 기본값)",
                    "profile": "load-test"},
    "storage": "PostgreSQL 데이터는 컨테이너 쓰기 계층(/pgdata), Kafka 로그와 Redis /data 는 tmpfs. 이름 붙은 볼륨 없음",
    "loadGenerator": "k6 를 같은 맥의 호스트에서 실행 (컨테이너 제한 밖)",
}

with open(out, "w", encoding="utf-8") as f:
    json.dump(env, f, ensure_ascii=False, indent=2)
print("environment ->", out)
