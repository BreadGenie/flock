#!/usr/bin/env python3
"""Own a coturn process and independently watch the CLI expiry supervisor."""
import argparse
import ctypes
import json
import os
from pathlib import Path
import re
import selectors
import signal
import socket
import stat
import subprocess
import sys
import time
import uuid

SCAN_INTERVAL = 75  # ms between scan starts
SCAN_TIMEOUT = 100  # whole CLI exchange, including all cancellations
HEARTBEAT_TIMEOUT = 300
STARTUP_TIMEOUT = 2000
CLOSE_TIMEOUT = 150  # first cancellation request to confirmed disappearance
MAX_LIST_BYTES = 1024 * 1024
PROMPT = b'> '
LOGIN = b'Enter password: \r\n'
TOTAL = re.compile(rb'  Total sessions: ([0-9]{1,5})')
ROW = re.compile(rb'    ([0-9]{1,5})\) id=([0-9]{18}), user <([0-9]{1,12}):([^<>\s]+)>:')
DETAIL = re.compile(rb'      (?:realm: |origin: |started[: ]|expired$|expiring in |client protocol |client addr |relay addr |fingerprints enforced: |mobile: |TLS method: |TLS cipher: |Max throughput: |usage: | rate: |peers:$|    \S)')


class Unavailable(Exception):
    pass


class StopRequested(Exception):
    pass


def now_ms():
    return time.clock_gettime_ns(time.CLOCK_BOOTTIME) // 1_000_000


def remaining(deadline):
    left = deadline - now_ms()
    if left <= 0:
        raise Unavailable('deadline missed')
    return left / 1000


def private_password(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as file:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600 or info.st_uid != os.getuid():
            raise Unavailable('password file must be a private regular file')
        password = file.read(50).strip()
    if not re.fullmatch(rb'[0-9a-f]{48}', password):
        raise Unavailable('unexpected password file format')
    return password


def receive(sock, marker, deadline):
    data = bytearray()
    while not data.endswith(marker):
        sock.settimeout(remaining(deadline))
        chunk = sock.recv(65536)
        if not chunk or len(data) + len(chunk) > MAX_LIST_BYTES:
            raise Unavailable('incomplete or oversized CLI response')
        data.extend(chunk)
    return bytes(data)


def send(sock, data, deadline):
    sock.settimeout(remaining(deadline))
    sock.sendall(data)


def parse_listing(listing):
    # Require sequential rows, distinct session IDs and the final unfiltered
    # count. A capped listing prints a warning and does not match this frame.
    lines = listing[:-len(PROMPT)].split(b'\r\n')
    if len(lines) < 3 or lines[-2:] != [b'', b'']:
        raise Unavailable('malformed CLI listing')
    total = TOTAL.fullmatch(lines[-3])
    rows = {}
    for line in lines[:-3]:
        row = ROW.fullmatch(line)
        if row:
            ordinal, sid, expiry, _ = row.groups()
            if int(ordinal) != len(rows) + 1 or sid in rows:
                raise Unavailable('duplicate or missing CLI session')
            rows[sid] = int(expiry)
        elif line and (not rows or not DETAIL.match(line)):
            raise Unavailable('unexpected CLI listing')
    if not total or int(total[1]) != len(rows):
        raise Unavailable('incomplete CLI listing')
    return rows


def login(port, password):
    retry_until = now_ms() + STARTUP_TIMEOUT
    while True:
        try:
            sock = socket.create_connection(('127.0.0.1', port), timeout=remaining(retry_until))
            break
        except ConnectionRefusedError:
            time.sleep(.025)
    try:
        deadline = now_ms() + SCAN_TIMEOUT
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        receive(sock, LOGIN, deadline)
        send(sock, password + b'\r\n', deadline)
        if receive(sock, PROMPT, deadline) != PROMPT:
            raise Unavailable('unexpected CLI login response')
        return sock
    except BaseException:
        sock.close()
        raise


def supervise(port, password_file):
    pending = {}
    os.set_blocking(sys.stdout.fileno(), False)
    with login(port, private_password(password_file)) as sock:
        next_scan = now_ms()
        while True:
            started = now_ms()
            if started > next_scan + (100 - SCAN_INTERVAL):
                raise Unavailable('scan started late')
            deadline = started + SCAN_TIMEOUT
            send(sock, b'ps\r\n', deadline)
            rows = parse_listing(receive(sock, PROMPT, deadline))
            listed = now_ms()
            utc_second = time.time_ns() // 1_000_000_000
            pending = {sid: since for sid, since in pending.items() if sid in rows}
            if any(listed - since >= CLOSE_TIMEOUT for since in pending.values()):
                raise Unavailable('cancellation not confirmed')
            expired = [sid for sid, end in rows.items() if end <= utc_second and sid not in pending]
            if expired:
                for sid in expired:
                    send(sock, b'cs ' + sid + b'\r\n', deadline)
                    if receive(sock, PROMPT, deadline) != PROMPT:
                        raise Unavailable('unexpected CLI cancellation response')
                pending.update(dict.fromkeys(expired, listed))
                print(f'expired={len(expired)} listed={len(rows)} list_ms={listed-started} cancel_ms={now_ms()-listed}', file=sys.stderr, flush=True)
            remaining(deadline)
            os.write(sys.stdout.fileno(), f'{now_ms()}\n'.encode())
            next_scan = started + SCAN_INTERVAL
            time.sleep(max(0, next_scan - now_ms()) / 1000)


def child_of(owner):
    # The kernel kills both children even when the owner is SIGKILLed.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(1, signal.SIGKILL, 0, 0, 0) != 0 or os.getppid() != owner:
        os._exit(1)


def own(args):
    health = args.health
    health.unlink(missing_ok=True)
    generation = uuid.uuid4().hex
    temp = health.with_name(f'{health.name}.{generation}.tmp')
    owner = os.getpid()
    children = []

    def stop(signum, frame):
        raise StopRequested

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        private_password(args.password_file)
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(('127.0.0.1', args.port))
        relay = subprocess.Popen([args.binary, '-c', args.config], preexec_fn=lambda: child_of(owner))
        children.append(relay)
        supervisor = subprocess.Popen(
            [sys.executable, __file__, 'scan', str(args.port), str(args.password_file)],
            stdout=subprocess.PIPE, preexec_fn=lambda: child_of(owner))
        children.append(supervisor)
        state = dict(generation=generation, ownerPid=owner, coturnPid=relay.pid, supervisorPid=supervisor.pid)
        deadline = now_ms() + STARTUP_TIMEOUT
        buffer = b''
        with selectors.DefaultSelector() as selector:
            selector.register(supervisor.stdout, selectors.EVENT_READ, 'heartbeat')
            for child in children:
                fd = os.pidfd_open(child.pid)
                selector.register(fd, selectors.EVENT_READ, 'exit')
            while True:
                ready = selector.select(remaining(deadline))
                if not ready or now_ms() >= deadline:
                    raise Unavailable('supervisor heartbeat timed out')
                if any(key.data == 'exit' for key, _ in ready):
                    raise Unavailable('owned process exited')
                chunk = os.read(supervisor.stdout.fileno(), 4096)
                if not chunk:
                    raise Unavailable('supervisor heartbeat closed')
                buffer += chunk
                while b'\n' in buffer:
                    line, buffer = buffer.split(b'\n', 1)
                    if not line.isdigit():
                        raise Unavailable('invalid supervisor heartbeat')
                    sent = int(line)
                    if sent > now_ms() or sent >= deadline or sent <= state.get('heartbeat', -1):
                        raise Unavailable('invalid supervisor heartbeat time')
                    deadline = sent + HEARTBEAT_TIMEOUT
                    remaining(deadline)
                    state['heartbeat'] = sent
                    temp.write_text(json.dumps(state), encoding='ascii')
                    temp.replace(health)
    except StopRequested:
        return 0
    finally:
        health.unlink(missing_ok=True)
        temp.unlink(missing_ok=True)
        for child in children:
            child.kill()
        for child in children:
            child.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('own', 'scan'))
    parser.add_argument('port', type=int)
    parser.add_argument('password_file', type=Path)
    parser.add_argument('health', type=Path, nargs='?')
    parser.add_argument('binary', nargs='?')
    parser.add_argument('config', nargs='?')
    args = parser.parse_args()
    try:
        if args.mode == 'scan':
            supervise(args.port, args.password_file)
        else:
            return own(args)
    except Unavailable as error:
        print(f'TURN supervision unavailable: {error}', file=sys.stderr)
    except OSError as error:
        print(f'TURN supervision unavailable: {type(error).__name__}', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
