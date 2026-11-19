#!/usr/bin/env python3
"""Experiment: independently stop one owned mediasoup worker at its next deadline."""
import json
import os
import selectors
import signal
import sys
import time

# Linux pidfds bind this supervisor to the original Worker, including after PID
# reuse. The timer shares the gateway's boottime domain and includes suspend.
pid = int(sys.argv[1])
worker = os.pidfd_open(pid)
with open(f'/proc/{pid}/stat', encoding='ascii') as stat:
    fields = stat.read().rsplit(') ', 1)[1].split()
if int(fields[1]) != int(sys.argv[2]) or os.getppid() != int(fields[1]) or fields[19] != sys.argv[3]:
    raise SystemExit('Unexpected mediasoup Worker identity')
timer = os.timerfd_create(time.CLOCK_BOOTTIME)
deadlines = {}
buffer = b''


def now_ms():
    return time.clock_gettime_ns(time.CLOCK_BOOTTIME) // 1_000_000


def kill_worker():
    try:
        signal.pidfd_send_signal(worker, signal.SIGKILL)
    except ProcessLookupError:
        pass


def expired():
    return deadlines and min(deadlines.values()) <= now_ms()


def accept(message):
    key = message['key']
    deadline = message.get('deadline')
    # Neither a queued replacement nor a late close can erase a missed bound.
    if expired():
        raise RuntimeError('jetbridge_deadline_expired')
    if deadline is None:
        deadlines.pop(key, None)
    elif deadline <= now_ms():
        raise ValueError('jetbridge_deadline_expired')
    else:
        deadlines[key] = deadline
    return {'id': message['id']}


try:
    with selectors.DefaultSelector() as selector:
        selector.register(worker, selectors.EVENT_READ)
        selector.register(timer, selectors.EVENT_READ)
        selector.register(sys.stdin, selectors.EVENT_READ)
        print('{"ready":true}', flush=True)
        while True:
            first = min(deadlines.values(), default=0)
            os.timerfd_settime(timer, flags=os.TFD_TIMER_ABSTIME, initial=first / 1000)
            events = selector.select()
            if any(key.fd == worker for key, _ in events):
                break
            if expired():
                kill_worker()
                break
            for key, _ in events:
                if key.fd == timer:
                    os.read(timer, 8)
                    continue
                data = os.read(key.fd, 65536)
                if not data:
                    raise EOFError('Gateway exited')
                buffer += data
                while b'\n' in buffer:
                    row, buffer = buffer.split(b'\n', 1)
                    message = json.loads(row)
                    try:
                        response = accept(message)
                    except ValueError as error:
                        response = {'id': message['id'], 'error': str(error)}
                    print(json.dumps(response), flush=True)
except (EOFError, RuntimeError, BrokenPipeError):
    kill_worker()
    raise SystemExit(1)
finally:
    os.close(timer)
    os.close(worker)
