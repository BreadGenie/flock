import copy
import hashlib
import math
import struct
import unittest

from protocol import CONFIGURATION, MODEL, REVISION
from worker import process, speech


class Control:
    def __init__(self):
        self.actions = []

    def __init__(self, audio=None):
        self.actions = []
        self.audio = audio

    def call(self, action, payload, source=None):
        self.actions.append((action, payload, source))
        return {'pcm': self.audio.hex()} if action == 'source' else None


class Recognizer:
    def __init__(self):
        self.heard = []

    def transcribe(self, pcm, sample_rate, *, hints=None, speaker_name=''):
        self.heard.append(len(pcm) / 2 / sample_rate)
        return 'I felt it in my bones'


def audio(*parts):
    """24 kHz PCM from (seconds, amplitude) parts: a tone when loud, faint noise otherwise."""
    samples = []
    for seconds, amplitude in parts:
        samples += [round(amplitude * math.sin(i / 7)) if amplitude > 100 else (i * 7919) % 61 - 30
                    for i in range(int(seconds * 24000))]
    return struct.pack(f'<{len(samples)}h', *samples)


class WorkerTests(unittest.TestCase):
    def source(self, pcm):
        return {'source_id': 's', 'speaker_id': 'ada', 'speaker_name': 'Ada', 'start_ms': 0,
                'end_ms': len(pcm) / 48, 'size': len(pcm), 'sha256': hashlib.sha256(pcm).hexdigest(),
                'sample_rate': 24000, 'complete': False}

    def recognize(self, pcm):
        control, recognizer = Control(pcm), Recognizer()
        claim = self.claim()
        claim['work']['sources'] = [self.source(pcm)]
        process(control, recognizer, claim)
        [checkpoint] = [payload for action, payload, _ in control.actions if action == 'checkpoint']
        return recognizer.heard, checkpoint

    def test_a_turn_starting_at_the_end_of_a_source_is_recognized_without_the_quiet_before_it(self):
        heard, checkpoint = self.recognize(audio((8.5, 0), (1.5, 4000)))
        self.assertEqual(len(heard), 1)
        self.assertAlmostEqual(heard[0], 2.0, delta=0.05)
        self.assertIs(checkpoint['transcribed'], True)

    def test_room_noise_ending_in_a_breath_is_silence(self):
        heard, checkpoint = self.recognize(audio((9.86, 0), (0.14, 1600)))
        self.assertEqual(heard, [])
        self.assertEqual((checkpoint['text'], checkpoint['transcribed']), ('', False))

    def test_speech_spread_across_a_source_is_recognized_whole(self):
        self.assertEqual(len(speech(audio((1, 4000), (8, 0), (1, 4000)))), 10 * 24000 * 2)

    def claim(self):
        return {'run': 'run', 'attempt': 'attempt', 'credential': 'fixture-credential',
                'work': {'model': {'identifier': MODEL, 'revision': REVISION, 'precision': 'float16',
                                   'configuration': copy.deepcopy(CONFIGURATION)},
                         'sources': [], 'hints': {}}}

    def test_mismatching_pinned_model_cannot_fetch_any_source(self):
        control = Control()
        claim = self.claim()
        claim['work']['model']['configuration']['num_beams'] = 2
        claim['work']['sources'] = [{'complete': False}]
        process(control, None, claim)
        self.assertEqual([action for action, _, _ in control.actions], ['finish'])
        self.assertIs(control.actions[0][1]['unsupported_model'], True)

    def test_completed_sources_do_not_invoke_recognition_again(self):
        control = Control()
        claim = self.claim()
        claim['work']['sources'] = [{'complete': True}]
        process(control, None, claim)
        self.assertEqual([action for action, _, _ in control.actions], ['finish'])
        self.assertIs(control.actions[0][1]['retry'], False)
