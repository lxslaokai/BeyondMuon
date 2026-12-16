import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agent import adviser, vault


class ProfileTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'local' / 'model.dpapi'
        self.store = vault.Store(self.path)
        self.data = dict(enabled=True, endpoint='https://example.test/v1/chat/completions',
                         name='example-model', key='disposable-test-value')

    def test_unavailable_never_writes_plaintext(self):
        store = vault.Store(None)
        self.assertFalse(store.public()['canSave'])
        with self.assertRaises(vault.ProfileError):
            store.save(self.data)
        self.assertEqual(store.configure(self.data).key, self.data['key'])
        self.assertFalse(self.path.exists())

    def test_environment_key_cannot_be_implicitly_copied(self):
        with patch.dict(os.environ, {'SCOUT_ENDPOINT': self.data['endpoint'], 'SCOUT_KEY': 'env-only'}):
            self.assertTrue(self.store.public()['hasKey'])
            with self.assertRaises(ValueError):
                self.store.save(dict(self.data, key=''))
            self.assertFalse(self.path.exists())

    def test_invalid_or_leaky_configuration_is_not_stored(self):
        for change in [dict(endpoint='http://remote.example/'), dict(key='bad key'),
                       dict(name=self.data['key']), dict(endpoint=self.data['endpoint'] + '?k=abc'),
                       dict(name=''), dict(enabled='yes')]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.store.save(dict(self.data, **change))
        self.assertFalse(self.path.exists())

    @unittest.skipUnless(os.name == 'nt', 'requires Windows DPAPI')
    def test_restart_encrypted_roundtrip_exact_binding_and_delete(self):
        saved = self.store.save(self.data)['saved']
        self.assertNotIn(self.data['key'], json.dumps(saved))
        ciphertext = self.path.read_bytes()
        for text in (self.data['key'], self.data['endpoint'], self.data['name']):
            self.assertNotIn(text.encode(), ciphertext)
        reopened = vault.Store(self.path)
        self.assertEqual(reopened.public()['saved'], saved)
        self.assertEqual(reopened.configure(saved).key, self.data['key'])
        self.assertIsNone(reopened.configure(dict(saved, enabled=False)))
        for target in [saved['endpoint'] + '/other', 'https://other.example/', 'http://127.0.0.1:2345/']:
            with self.assertRaises(ValueError):
                reopened.configure(dict(saved, endpoint=target))
            with self.assertRaises(ValueError):
                reopened.save(dict(saved, endpoint=target))
        self.assertIsNone(reopened.clear()['saved'])
        self.assertFalse(self.path.exists())
        with self.assertRaises(ValueError):
            self.store.configure(saved)

    @unittest.skipUnless(os.name == 'nt', 'requires Windows DPAPI')
    def test_rotate_disable_and_failed_write_preserve_last_good_profile(self):
        old = self.store.save(self.data)['saved']
        current = self.store.save(dict(old, key='test-replacement', name='second', enabled=False))['saved']
        self.assertFalse(current['enabled'])
        self.assertNotEqual(current['savedId'], old['savedId'])
        with self.assertRaises(ValueError):
            self.store.configure(old)
        with patch('agent.vault.os.replace', side_effect=PermissionError('sensitive details')):
            with self.assertRaises(vault.ProfileError) as cm:
                self.store.save(self.data)
            self.assertNotIn('sensitive', str(cm.exception))
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])
        active = self.store.save(dict(current, enabled=True))['saved']
        self.assertEqual(self.store.configure(active), adviser.Model(self.data['endpoint'], 'second', 'test-replacement'))

    @unittest.skipUnless(os.name == 'nt', 'requires Windows DPAPI')
    def test_corruption_is_not_silent_or_a_reason_to_use_another_credential(self):
        saved = self.store.save(self.data)['saved']
        self.path.write_bytes(b'not a valid DPAPI profile')
        info = self.store.public()
        self.assertIsNone(info['saved'])
        self.assertTrue(info['savedError'])
        with self.assertRaises(vault.ProfileError):
            self.store.configure(saved)
        self.assertFalse(self.store.clear()['savedError'])
