"""Exercise the TURN process-owner interface with a local CLI test double."""
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
OWNER = ROOT / 'scripts/turn-session-supervisor.py'
PASSWORD = b'0' * 48


def serve(config):
    directory = Path(config).parent
    (directory / 'relay.pid').write_text(str(os.getpid()))
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(('127.0.0.1', int(Path(config).read_text())))
        listener.listen()
        with listener.accept()[0] as client, client.makefile('rb') as commands:
            client.sendall(b'Enter password: \r\n')
            if commands.readline().strip() != PASSWORD or (directory / 'bad-login').exists():
                client.sendall(b'Enter password: \r\n')
                return
            client.sendall(b'> ')
            for line in commands:
                if (directory / 'slow').exists():
                    time.sleep(2)
                if (directory / 'truncated').exists():
                    client.sendall(b'\r\n  Total sessions: 2\r\n\r\n> ')
                elif line.strip() == b'ps':
                    client.sendall(b'\r\n  Total sessions: 0\r\n\r\n> ')
                else:
                    raise AssertionError('unexpected command')
        # A lost supervisor should stop the relay even if the CLI disconnects.
        time.sleep(10)


class ProcessOwner(unittest.TestCase):
    def test_supervisor_faults_stop_relay_and_invalidate_readiness(self):
        for fault in ('killed', 'paused', 'bad-login', 'slow', 'truncated', 'relay-killed', 'owner-killed'):
            with self.subTest(fault=fault), tempfile.TemporaryDirectory() as tmp:
                directory = Path(tmp)
                with socket.socket() as reserved:
                    reserved.bind(('127.0.0.1', 0))
                    port = reserved.getsockname()[1]
                config = directory / 'config'
                config.write_text(str(port))
                password = directory / 'password'
                password.touch(mode=0o600)
                password.write_bytes(PASSWORD)
                health = directory / 'health'
                if fault == 'bad-login':
                    (directory / fault).touch()
                executable = directory / 'fake-relay'
                executable.write_text(f'#!{sys.executable}\nimport runpy\nrunpy.run_path({str(Path(__file__).resolve())!r}, run_name="fixture")["serve"](__import__("sys").argv[2])\n')
                executable.chmod(0o700)
                command = [sys.executable, str(OWNER), 'own', str(port), str(password), str(health), str(executable), str(config)]
                owner = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                try:
                    if fault != 'bad-login':
                        self.wait_for(health.exists)
                        state = json.loads(health.read_text())
                        if fault in ('killed', 'paused'):
                            os.kill(state['supervisorPid'], signal.SIGSTOP if fault == 'paused' else signal.SIGKILL)
                        elif fault == 'relay-killed':
                            os.kill(state['coturnPid'], signal.SIGKILL)
                        elif fault == 'owner-killed':
                            owner.kill()
                        else:
                            (directory / fault).touch()
                    self.assertNotEqual(owner.wait(timeout=2), 0)
                    if fault != 'owner-killed':
                        self.assertFalse(health.exists())
                    relay_pid = int((directory / 'relay.pid').read_text())
                    self.wait_for(lambda: not self.running(relay_pid))
                    if fault == 'owner-killed':
                        self.wait_for(lambda: not self.running(state['supervisorPid']))
                    if fault in ('killed', 'paused', 'relay-killed', 'owner-killed'):
                        owner = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        def recovered():
                            if not health.exists():
                                return False
                            try:
                                return json.loads(health.read_text())['generation'] != state['generation']
                            except FileNotFoundError:
                                return False
                        self.wait_for(recovered)
                        owner.terminate()
                        self.assertEqual(owner.wait(timeout=2), 0)
                        self.assertFalse(health.exists())
                finally:
                    if owner.poll() is None:
                        owner.kill()
                        owner.wait()

    @staticmethod
    def running(pid):
        try:
            return (Path('/proc') / str(pid) / 'stat').read_text().rsplit(') ', 1)[1][0] != 'Z'
        except FileNotFoundError:
            return False

    def wait_for(self, condition):
        limit = time.monotonic() + 2
        while not condition():
            if time.monotonic() >= limit:
                self.fail('process-owner state did not converge')
            time.sleep(.01)


if __name__ == '__main__':
    unittest.main()
