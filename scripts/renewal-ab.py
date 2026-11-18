#!/usr/bin/env python3
"""Compare renewal on one browser at a time using the installed devbox stack."""
import argparse
from contextlib import ExitStack, contextmanager, nullcontext
from hashlib import file_digest
import json
import os
from pathlib import Path
import shlex
import shutil
import socket
import subprocess
import tempfile
from threading import Event, Thread
import time
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
NODE_MODULES = ROOT / "node_modules"
DATA = ROOT / ".dev/data"
ARTIFACTS = ROOT / "docs/renewal-gap-artifacts"
GATEWAY_PORT, DEMO_PORT, RTC_PORT = 18780, 18781, 51180
WORKERS = 7
TESTS = {
    "scheduled": "scheduled renewal preserves",
    "reduction": "permission reduction stops",
    "fallback": "a stalled high camera layer falls back",
}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def command(args, *, cwd=ROOT, env=None, log=None):
    return subprocess.run(args, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT)


def header(log, sha, args):
    log.write(f"HOST: {socket.gethostname()}\nSHA: {sha}\nCOMMAND: {shlex.join(args)}\n")
    log.flush()


def host_load(log, label):
    log.write(f"HOST_LOAD {label} {time.time_ns() // 1_000_000}\n")
    for name in ("loadavg", "pressure/cpu", "pressure/memory"):
        log.write(f"/proc/{name} {(Path('/proc') / name).read_text()}")
    log.write(f"DISK_FREE_BYTES {shutil.disk_usage(ROOT).free}\n")
    log.flush()
    if shutil.disk_usage(ROOT).free < 9 * 1024**3:
        raise RuntimeError("Less than 9 GiB disk free")


def prepare(path, sha, logdir, stack, *, observe_turn_log, revision_tests, worker):
    with (logdir / f"build-{sha[:12]}.log").open("x") as log:
        args = ["git", "worktree", "add", "--detach", "--no-checkout", str(path), sha]
        header(log, sha, args)
        code = 1
        try:
            command(args, log=log).check_returncode()
            stack.callback(remove_worktree, path)
            paths = ["packages", "examples/two-person", "scripts", "workers/recording"]
            if revision_tests:
                paths.append("tests/browser")
            command(["git", "sparse-checkout", "set", *paths], cwd=path, log=log).check_returncode()
            command(["git", "checkout", "--detach", sha], cwd=path, log=log).check_returncode()

            modules = path / "node_modules"
            modules.mkdir()
            for entry in NODE_MODULES.iterdir():
                if entry.name == "@jetbridge":
                    continue
                if entry.name == "mediasoup" and worker:
                    install_worker(entry, modules / entry.name, worker)
                else:
                    (modules / entry.name).symlink_to(entry)
            (modules / "@jetbridge").mkdir()
            for package in (path / "packages").iterdir():
                (modules / "@jetbridge" / package.name).symlink_to(package)
            dev = path / ".dev"
            dev.mkdir()
            (dev / "data").mkdir()
            dev_files = ["turnserver.conf"]
            if worker:
                with worker.open("rb") as binary:
                    digest = file_digest(binary, "sha256").hexdigest()
                (dev / "native-worker.sha256").write_text(f"{digest}  mediasoup-worker\n")
                log.write(f"NATIVE_WORKER_SHA256 {digest}\n")
            else:
                dev_files.append("native-worker.sha256")
            if observe_turn_log:
                dev_files.append("turn.log")
            for name in dev_files:
                (dev / name).symlink_to(ROOT / ".dev" / name)
            for name in ("fleet-secret", "turn-secret", "backend-alpha.json"):
                (dev / "data" / name).symlink_to(DATA / name)

            for argv, cwd in [
                (["yarn", "build"], path),
                ([str(ROOT / "examples/two-person/node_modules/.bin/vite"), "build"],
                 path / "examples/two-person"),
            ]:
                log.write(f"COMMAND: {shlex.join(argv)}\n")
                log.flush()
                command(argv, cwd=cwd, log=log).check_returncode()
            code = 0
        finally:
            log.write(f"EXIT: {code}\n")


def install_worker(installed, destination, binary):
    # Keep module resolution and verifyNative() scoped to this worktree.
    (destination / "node").mkdir(parents=True)
    shutil.copytree(installed / "node/lib", destination / "node/lib")
    shutil.copyfile(installed / "package.json", destination / "package.json")
    release = destination / "worker/out/Release"
    release.mkdir(parents=True)
    (release / "mediasoup-worker").symlink_to(binary)


def remove_scratch_dir(path):
    if not any(path.iterdir()):
        path.rmdir()


def remove_worktree(path):
    # An undrained spool still needs its owning gateway and credentials to retry.
    if (path / ".dev/retain-for-metering").exists():
        print(f"Retaining worktree with pending metering: {path}", flush=True)
        return
    command(["git", "worktree", "remove", "--force", str(path)]).check_returncode()


def wait_ready(url, process):
    for _ in range(100):
        if process.poll() is not None:
            break
        try:
            with urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except (URLError, TimeoutError):
            time.sleep(0.1)
    raise RuntimeError(f"Fixture did not start: {url}")


@contextmanager
def service(argv, cwd, env, log, url=None):
    with subprocess.Popen(argv, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT) as process:
        try:
            if url:
                wait_ready(url, process)
            yield
        finally:
            if process.poll() is None:
                process.terminate()
            process.wait(timeout=60)


def drain_metering(gateway, log):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        with urlopen(gateway + "/health", timeout=3) as response:
            metering = json.load(response)["metering"]
        if metering.get("rejected"):
            break
        if metering["pending"] == 0 and not metering.get("deferred", 0):
            log.write("METERING_DRAIN pending=0 deferred=0\n")
            return True
        time.sleep(0.25)
    return False


@contextmanager
def scratch_gateway(tree, env, label):
    # Refuse to start or test against a service already using these ports.
    with ExitStack() as sockets:
        for port in (GATEWAY_PORT, DEMO_PORT):
            listener = sockets.enter_context(socket.socket())
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", port))
        for port in range(RTC_PORT, RTC_PORT + WORKERS):
            sockets.enter_context(socket.socket(type=socket.SOCK_DGRAM)).bind(("127.0.0.1", port))
    fixture_env = dict(
        env, SERVER_PORT=str(GATEWAY_PORT), DEMO_PORT=str(DEMO_PORT),
        RTC_PORT=str(RTC_PORT), JETBRIDGE_WORKERS=str(WORKERS),
        RTC_LISTEN_IP="127.0.0.1", RTC_ANNOUNCED_IP="127.0.0.1",
        CONTROL_URL="http://127.0.0.1:8020", JETBRIDGE_DATA_DIR=str(tree / ".dev/data"),
        JETBRIDGE_CREDENTIALS=str(DATA / "backend-alpha.json"),
        TURN_SECRET_FILE=str(DATA / "turn-secret"),
        TURN_URLS="turn:127.0.0.1:3478?transport=udp,turn:127.0.0.1:3478?transport=tcp,"
                  "turns:127.0.0.1:5349?transport=tcp",
    )
    fixture_env.pop("JETBRIDGE_PROCESSING_POOL", None)
    fixture_env.pop("MEDIASOUP_WORKER_BIN", None)
    gateway = f"http://127.0.0.1:{GATEWAY_PORT}"
    demo = f"http://127.0.0.1:{DEMO_PORT}"
    # Service logs stay private, outside the evidence directory.
    with (tree / ".dev" / f"{label}.log").open("x") as log:
        drained = False
        try:
            with service(["node", "packages/server/dist/index.js"], tree, fixture_env, log, gateway+"/health"):
                try:
                    with service(["node", "backend.mjs"], tree / "examples/two-person", fixture_env, log, demo+"/config"):
                        yield dict(env, SEAMLESS_GATEWAY=gateway, SEAMLESS_DEMO=demo)
                finally:
                    drained = drain_metering(gateway, log)
                    if not drained:
                        raise RuntimeError("Scratch metering did not drain")
        finally:
            if not drained:
                (tree / ".dev/retain-for-metering").touch()


@contextmanager
def host_heartbeat(log):
    stop = Event()
    pauses = []

    def sample():
        previous = time.time_ns()
        while not stop.wait(0.020):
            at = time.time_ns()
            if at - previous > 75_000_000:
                pauses.append((previous, at))
            previous = at

    thread = Thread(target=sample)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join()
        for start, end in pauses:
            log.write(f"HOST_HEARTBEAT_GAP {start / 1e6:.3f} {end / 1e6:.3f}\n")


def run(sha, case, label, env, logdir, *, test_root=ROOT):
    args = ["node_modules/.bin/playwright", "test", "-c", "scripts/renewal-ab.config.ts",
            "-g", TESTS[case], "--output", str(Path(env["TMPDIR"]) / "test-results")]
    public_env = [f"{name}={env[name]}" for name in (
        "PLAYWRIGHT_HOST_PLATFORM_OVERRIDE", "FAULT_BROWSER", "SEAMLESS_GATEWAY",
        "SEAMLESS_DEMO", "SEAMLESS_ICE", "SEAMLESS_TRACE", "TMPDIR",
    ) if name in env]
    with (logdir / f"{label}.log").open("x") as log:
        header(log, sha, ["env", *public_env, *args])
        log.write(f"START_MS {time.time_ns() // 1_000_000}\n")
        host_load(log, "before")
        code = 1
        try:
            heartbeat = host_heartbeat(log) if env.get("SEAMLESS_TRACE") == "1" else nullcontext()
            with heartbeat:
                code = command(args, cwd=test_root, env=env, log=log).returncode
        finally:
            log.write(f"EXIT: {code}\n")
            host_load(log, "after")
    print(f"{label} {sha[:12]} exit {code}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("a")
    parser.add_argument("b")
    parser.add_argument("--runs", type=int, default=20)
    parser.add_argument("--browser", choices=["chromium", "firefox"], default="chromium")
    parser.add_argument("--case", choices=TESTS, action="append")
    parser.add_argument("--mode", choices=["fair", "historical"], default="fair",
                        help="historical runs A on the existing live stack, then B on scratch")
    parser.add_argument("--worker-a", type=Path)
    parser.add_argument("--worker-b", type=Path)
    parser.add_argument("--revision-tests", action="store_true",
                        help="use each revision's observer and test config when qualifying a test fix")
    parser.add_argument("--label", required=True)
    args = parser.parse_args()
    if args.runs < 1 or not args.label.replace("-", "").isalnum():
        parser.error("Use positive repeats and an alphanumeric or hyphenated label")
    revisions = [git("rev-parse", "--verify", rev+"^{commit}") for rev in (args.a, args.b)]
    if args.mode == "historical":
        if args.revision_tests:
            parser.error("--revision-tests requires the fair mode")
        app_diff = command(["git", "diff", "--quiet", revisions[0], "--",
                            "packages", "apps", "examples/two-person", "workers"])
        if app_diff.returncode:
            parser.error("Historical A must match the application source deployed to the live stack")
    workers = [path.resolve(strict=True) if path else None for path in (args.worker_a, args.worker_b)]
    if revisions[0] == revisions[1] and workers[0] != workers[1]:
        parser.error("Distinct native binaries require distinct revision labels")
    cases = args.case or ["scheduled", "reduction"]
    logdir = ARTIFACTS / args.label
    logdir.mkdir(parents=True)
    with ExitStack() as stack:
        tmp = stack.enter_context(tempfile.TemporaryDirectory(prefix="jetbridge-renewal-", dir="/dev/shm"))
        env = dict(os.environ, TMPDIR=tmp, FAULT_BROWSER=args.browser,
                   PLAYWRIGHT_HOST_PLATFORM_OVERRIDE="ubuntu24.04-x64")
        for name in ("SEAMLESS_GATEWAY", "SEAMLESS_DEMO", "SEAMLESS_CONSUMER_DIR"):
            env.pop(name, None)
        if args.browser == "firefox":
            lib = ROOT / ".dev/pulse-deps/root/usr/lib"
            pulse_modules = lib / "pulse-17.0+dfsg1/modules"
            env["LD_LIBRARY_PATH"] = ":".join(map(str, [
                lib / "x86_64-linux-gnu", lib / "x86_64-linux-gnu/pulseaudio", pulse_modules,
                ROOT / ".dev/firefox-deps/root/usr/lib/x86_64-linux-gnu",
                env.get("LD_LIBRARY_PATH", ""),
            ])).rstrip(":")
            sock = Path(tmp) / "pulse.sock"
            env["PULSE_SERVER"] = f"unix:{sock}"
            pulse_log = stack.enter_context((Path(tmp) / "pulse.log").open("w"))
            stack.enter_context(service(
                [str(lib / "../bin/pulseaudio"), "--daemonize=no", "--exit-idle-time=-1",
                 "--use-pid-file=no", f"--dl-search-path={pulse_modules}", "-n",
                 f"--load=module-native-protocol-unix socket={sock} auth-anonymous=1",
                 "--load=module-null-sink sink_name=jetbridge_renewal"], ROOT, env, pulse_log,
            ))
            for _ in range(100):
                if sock.is_socket():
                    break
                time.sleep(0.1)
            if not sock.is_socket():
                raise RuntimeError("Firefox audio sink did not start")

        trees = {}
        native_for = dict(zip(revisions, workers))
        for sha in dict.fromkeys(revisions if args.mode == "fair" else revisions[1:]):
            scratch = Path(tempfile.mkdtemp(prefix="renewal-ab-", dir=ROOT / ".dev"))
            stack.callback(remove_scratch_dir, scratch)
            trees[sha] = scratch / "checkout"
            prepare(trees[sha], sha, logdir, stack,
                    observe_turn_log=args.mode == "fair", revision_tests=args.revision_tests,
                    worker=native_for[sha])

        if args.mode == "historical":
            for i in range(1, args.runs + 1):
                for case in cases:
                    run(revisions[0], case, f"{i:02d}-{case}-A", env, logdir)
            with scratch_gateway(trees[revisions[1]], env, "historical-B") as fixture_env:
                for i in range(1, args.runs + 1):
                    for case in cases:
                        run(revisions[1], case, f"{i:02d}-{case}-B", fixture_env, logdir)
        else:
            for case in cases:
                for i in range(1, args.runs + 1):
                    for side, sha in zip("AB", revisions):
                        label = f"{i:02d}-{case}-{side}"
                        with scratch_gateway(trees[sha], env, label) as fixture_env:
                            run(sha, case, label, fixture_env, logdir,
                                test_root=trees[sha] if args.revision_tests else ROOT)


if __name__ == "__main__":
    main()
