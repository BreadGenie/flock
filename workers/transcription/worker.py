"""Run a leased batch job through the internal Jetbridge control interface."""

import json
import os
import sys
import threading
import time
from pathlib import Path
from uuid import uuid4
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from protocol import Source, WorkError, origin, validate_model
from recognizer import TrelisRecognizer


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Control:
    def __init__(self, url, secret):
        self.url = origin(url, allow_http=True)
        if self.url.startswith('http://') and not self.url.startswith(('http://127.0.0.1:', 'http://[::1]:')):
            raise ValueError('Cleartext control requires a loopback tunnel')
        self.secret = secret
        self.worker = uuid4().hex
        self.opener = build_opener(NoRedirect())

    def call(self, action, payload, source=None):
        path = '/internal/v1/transcription-' + action
        if source is not None:
            path += '/' + source
        req = Request(self.url + path, json.dumps(dict(payload, pool='transcription', worker=self.worker), ensure_ascii=False).encode(),
                      headers={'authorization': 'Bearer ' + self.secret, 'x-jetbridge-protocol': '1',
                               'content-type': 'application/json'}, method='POST')
        try:
            with self.opener.open(req, timeout=9) as response:
                return json.loads(response.read(24 * 1024 * 1024))
        except (HTTPError, URLError, OSError, ValueError):
            raise WorkError('control_unavailable', transient=True) from None


def process(control, recognizer, claim):
    fence = {key: claim[key] for key in ('run', 'attempt', 'credential')}
    job = claim['work']
    try:
        validate_model(job['model'])
    except WorkError:
        control.call('finish', dict(fence, unsupported_model=True))
        return
    done = threading.Event()
    lost = threading.Event()

    def renew():
        while not done.wait(5):
            try:
                control.call('heartbeat', fence)
            except WorkError:
                lost.set()
                return

    renewal = threading.Thread(target=renew, daemon=True)
    renewal.start()
    try:
        incomplete = False
        for entry in job['sources']:
            if lost.is_set():
                return
            if entry['complete']:
                continue
            try:
                source = Source.parse(entry)
                response = control.call('source', fence, source=source.source_id)
                pcm = bytes.fromhex(response['pcm'])
                source.check_audio(pcm)
                # Avoid inference for near-digital silence. The capture source
                # remains intact and is still attributed on the shared timeline.
                signal = memoryview(pcm).cast('h')
                transcribed = max(map(abs, signal)) > 128
                text = recognizer.transcribe(pcm, source.sample_rate, hints=job['hints'],
                                             speaker_name=source.speaker_name) if transcribed else ''
                if lost.is_set():
                    return
                control.call('checkpoint', dict(fence, source=source.source_id, text=text,
                                                transcribed=transcribed))
            except (WorkError, RuntimeError, ValueError):
                incomplete = True
        if not lost.is_set():
            control.call('finish', dict(fence, retry=incomplete))
    finally:
        done.set()
        renewal.join()


def main():
    control = Control(os.environ['JETBRIDGE_TRANSCRIPTION_CONTROL'],
                      Path(os.environ['JETBRIDGE_TRANSCRIPTION_KEY_FILE']).read_text().strip())
    try:
        recognizer = TrelisRecognizer(os.environ['JETBRIDGE_TRANSCRIPTION_MODEL_CACHE'], allocator_gib=5)
    except Exception:
        print('Transcription model initialization failed', file=sys.stderr, flush=True)
        return 1
    print('Transcription worker ready', flush=True)
    if sys.argv[1:] == ["--check-model"]:
        return 0
    while True:
        try:
            claim = control.call('claim', {})
            if claim:
                process(control, recognizer, claim)
            else:
                time.sleep(1)
        except WorkError:
            time.sleep(2)


if __name__ == '__main__':
    sys.exit(main())
