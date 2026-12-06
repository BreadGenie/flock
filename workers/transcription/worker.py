"""Run a leased batch job through the internal Flock control interface."""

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
                      headers={'authorization': 'Bearer ' + self.secret, 'x-flock-protocol': '1',
                               'content-type': 'application/json'}, method='POST')
        try:
            with self.opener.open(req, timeout=9) as response:
                return json.loads(response.read(24 * 1024 * 1024))
        except (HTTPError, URLError, OSError, ValueError):
            raise WorkError('control_unavailable', transient=True) from None


FRAME = 480              # 20 ms at 24 kHz
LEVEL = 128              # a frame peaking at or below this is room noise
MIN_SOUNDING_FRAMES = 13  # 260 ms; less is a breath or a click, not a word
PAD_FRAMES = 25          # keep 500 ms of quiet around the speech


def speech(pcm: bytes) -> bytes:
    """The part of a source worth recognizing, or nothing.

    A turn often begins in the last moment of a 10 s source. Given seconds of
    room noise ending in a breath, the model detects the wrong language and
    repeats one token until it runs out, so every attempt fails and the source
    becomes a gap; given the breath alone, it invents a word. Recognize only
    the span from the first to the last sounding frame, padded, and treat a
    source with under a quarter second of sound as silence.
    """
    signal = memoryview(pcm).cast('h')
    sounding = [i for i in range(0, len(signal), FRAME) if max(map(abs, signal[i:i + FRAME])) > LEVEL]
    if len(sounding) < MIN_SOUNDING_FRAMES:
        return b''
    start = max(0, sounding[0] - PAD_FRAMES * FRAME)
    end = min(len(signal), sounding[-1] + FRAME + PAD_FRAMES * FRAME)
    return pcm[2 * start:2 * end]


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
                # Skip inference for silence. The capture source remains intact
                # and is still attributed on the shared timeline.
                heard = speech(pcm)
                transcribed = bool(heard)
                text = recognizer.transcribe(heard, source.sample_rate, hints=job['hints'],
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
    control = Control(os.environ['FLOCK_TRANSCRIPTION_CONTROL'],
                      Path(os.environ['FLOCK_TRANSCRIPTION_KEY_FILE']).read_text().strip())
    try:
        recognizer = TrelisRecognizer(os.environ['FLOCK_TRANSCRIPTION_MODEL_CACHE'], allocator_gib=5)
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
