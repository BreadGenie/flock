#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

command -v uv >/dev/null || { echo 'Install uv before starting the CI control bench.' >&2; exit 1; }

vendor="$PWD/.dev/ci-control"
mkdir -p "$vendor"
stage=$(mktemp -d "$vendor/install.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT

download() {
  local url="$1" digest="$2" archive="$3"
  curl --fail --silent --show-error --location --retry 3 "$url" --output "$archive"
  printf '%s  %s\n' "$digest" "$archive" | sha256sum --check --strict
}

mariadb_version=11.8.6
mariadb="mariadb-$mariadb_version-linux-systemd-x86_64"
export CONTROL_MARIADB_HOME="$vendor/$mariadb"
if [[ ! -x "$CONTROL_MARIADB_HOME/bin/mariadbd" ]]; then
  download "https://archive.mariadb.org/mariadb-$mariadb_version/bintar-linux-systemd-x86_64/$mariadb.tar.gz" \
    9367b26f63a7f4936acf914a987d15f37e2449ef568552b70d3c4ffa48896f8b "$stage/mariadb.tar.gz"
  tar -xzf "$stage/mariadb.tar.gz" -C "$stage" --exclude='*/mariadb-test' --exclude='*/sql-bench'
  rm -- "$stage/mariadb.tar.gz"
  mv -T "$stage/$mariadb" "$CONTROL_MARIADB_HOME"
fi

redis=redis-7.2.17
redis_home="$vendor/$redis"
if [[ ! -x "$redis_home/bin/redis-server" ]]; then
  download "https://download.redis.io/releases/$redis.tar.gz" \
    07c679c013fd82513299733bddf91999bbbc830351ec9ea985a533b09a595d76 "$stage/redis.tar.gz"
  tar -xzf "$stage/redis.tar.gz" -C "$stage"
  make -s -C "$stage/$redis/src" -j 4 MALLOC=libc OPTIMIZATION=-O2 BUILD_TLS=no USE_SYSTEMD=no redis-server redis-cli
  mkdir -p "$stage/redis-bin/bin"
  install "$stage/$redis/src/redis-server" "$stage/$redis/src/redis-cli" "$stage/redis-bin/bin/"
  mv -T "$stage/redis-bin" "$redis_home"
fi

export PATH="$redis_home/bin:$PATH"
export FLOCK_CONTROL_SERVICE=1
export CONTROL_DB_BUFFER_POOL_SIZE=256M CONTROL_DB_BUFFER_POOL_MAX=256M
# mysqlclient builds against the headers and shared library bundled with MariaDB.
export MYSQLCLIENT_CFLAGS="$("$CONTROL_MARIADB_HOME/bin/mariadb_config" --cflags)"
export MYSQLCLIENT_LDFLAGS="$("$CONTROL_MARIADB_HOME/bin/mariadb_config" --libs) -Wl,-rpath,$CONTROL_MARIADB_HOME/lib"
./scripts/control-bench.sh start

data_dir="${FLOCK_DATA_DIR:-$PWD/.dev/data}"
curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 1 --max-time 10 \
  --header "Authorization: Bearer $(cat "$data_dir/fleet-secret")" --header 'X-Flock-Protocol: 1' \
  --data '{}' "http://127.0.0.1:${CONTROL_PORT:-8020}/internal/v1/health" >/dev/null

if [[ -n "${GITHUB_ENV:-}" ]]; then
  printf 'CONTROL_MARIADB_HOME=%s\nFLOCK_CONTROL_SERVICE=%s\n' "$CONTROL_MARIADB_HOME" "$FLOCK_CONTROL_SERVICE" >>"$GITHUB_ENV"
fi
if [[ -n "${GITHUB_PATH:-}" ]]; then
  # The TURN supervisor uses Python's timerfd API, including in media jobs.
  printf '%s\n' "$redis_home/bin" "$PWD/.dev/control-bench/env/bin" >>"$GITHUB_PATH"
fi
