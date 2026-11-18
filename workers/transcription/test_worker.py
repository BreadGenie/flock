import copy
import unittest

from protocol import CONFIGURATION, MODEL, REVISION
from worker import process


class Control:
    def __init__(self):
        self.actions = []

    def call(self, action, payload, source=None):
        self.actions.append((action, payload, source))
        return None


class WorkerTests(unittest.TestCase):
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
