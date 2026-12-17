"""Simulated adb boundary, real isolated loopback companion. Never contact a device."""
from http.client import HTTPConnection
import os
import subprocess
import unittest
from unittest.mock import patch

from agent import usb, web


class Device:
    def __init__(self):
        self.entries = 'TEST device product:foo transport_id:14'
        self.serial = 'TEST'
        self.routes = {'tcp:9090': 'tcp:6060'}
        self.actions = []

    def __call__(self, *args):
        if args == ('devices', '-l'):
            return 'List of devices attached\n' + self.entries + '\n'
        if args == ('-d', 'get-serialno'):
            return self.serial
        if args[:3] != ('-t', '14', 'reverse'):
            raise AssertionError(args)
        cmd = args[3:]
        if cmd == ('--list',):
            return '\n'.join(f'(reverse) {src} {dst}' for src, dst in self.routes.items())
        self.actions.append(cmd)
        if cmd[0] == '--no-rebind' and cmd[1] not in self.routes:
            self.routes[cmd[1]] = cmd[2]
        elif cmd[0] == '--remove':
            del self.routes[cmd[1]]
        else:
            raise AssertionError(cmd)
        return ''


class UsbTests(unittest.TestCase):
    def setUp(self):
        self.device = Device()

    def test_untrusted_or_ambiguous_devices_never_get_a_route(self):
        for entry in ('', 'TEST unauthorized', 'TEST offline', 'TEST device',
                      'TEST device transport_id:14\nSECOND device transport_id:21'):
            with self.subTest(entry=entry), self.assertRaises(usb.UsbError):
                self.device.entries = entry
                usb.select_device(self.device)
        self.assertEqual(self.device.actions, [])

    def test_non_usb_or_swapped_device_is_rejected(self):
        self.device.serial = 'OTHER'
        with self.assertRaises(usb.UsbError):
            usb.select_device(self.device)

    def test_occupied_phone_port_is_never_replaced_or_removed(self):
        for dst in ('tcp:8878', 'tcp:8765'):
            self.device.routes['tcp:8878'] = dst
            with self.assertRaises(usb.UsbError), usb.reverse(self.device, '14'):
                self.fail('route collision')
        self.assertEqual(self.device.actions, [])

    def test_interrupt_removes_only_the_owned_route(self):
        with self.assertRaises(KeyboardInterrupt), usb.reverse(self.device, '14'):
            self.assertEqual(self.device.routes['tcp:8878'], 'tcp:8878')
            raise KeyboardInterrupt()
        self.assertEqual(self.device.actions, [('--no-rebind', 'tcp:8878', 'tcp:8878'),
                                               ('--remove', 'tcp:8878')])
        self.assertEqual(self.device.routes, {'tcp:9090': 'tcp:6060'})

    def test_another_mapping_after_connection_is_preserved(self):
        with self.assertRaises(usb.UsbError), usb.reverse(self.device, '14'):
            self.device.routes['tcp:8878'] = 'tcp:8888'
        self.assertEqual(len(self.device.actions), 1)
        self.assertEqual(self.device.routes['tcp:8878'], 'tcp:8888')

    def test_isolated_loopback_service_is_closed_on_exit(self):
        with patch('agent.vault.current_user', side_effect=AssertionError), usb.companion(0) as port:
            self.assertTrue(web.same_instance(port, companion=True))
            self.assertFalse(web.same_instance(port))
            conn = HTTPConnection('127.0.0.1', port, timeout=2)
            conn.request('GET', '/api/settings')
            self.assertEqual(conn.getresponse().status, 403)
            conn.close()
        self.assertFalse(web.same_instance(port, companion=True))

    def test_existing_listener_not_adopted(self):
        with web.make_server(0, companion=True) as occupied:
            with self.assertRaises(usb.UsbError), usb.companion(occupied.server_port):
                self.fail('must bind a new listener')

    def test_wrong_service_never_gets_forwarded(self):
        with patch('agent.web.same_instance', return_value=False):
            with self.assertRaises(usb.UsbError), usb.companion(0):
                self.fail('wrong service accepted')

    def test_user_cancellation_precedes_mapping(self):
        with patch('builtins.input', return_value='n'), patch('agent.usb.companion', side_effect=AssertionError):
            usb.connect(self.device)
        self.assertEqual(self.device.actions, [])

    def test_transport_changed_during_confirmation(self):
        def replace(prompt):
            self.device.entries = 'TEST device transport_id:88'
            return 'y'
        with patch('builtins.input', side_effect=replace), patch('agent.usb.companion', side_effect=AssertionError):
            with self.assertRaises(usb.UsbError):
                usb.connect(self.device)
        self.assertEqual(self.device.actions, [])

    def test_no_tool_and_timeout_are_actionable_without_device_identifiers(self):
        with patch.dict(os.environ, {'PATH':''}, clear=True):
            with self.assertRaisesRegex(usb.UsbError, 'Platform-Tools'):
                usb.find_adb()
        with patch('subprocess.run', side_effect=subprocess.TimeoutExpired('adb', 5)):
            with self.assertRaisesRegex(usb.UsbError, '超时'):
                usb.run_adb('adb', 'devices', '-l')

    def test_reject_remote_adb_server(self):
        with patch.dict(os.environ, {'ADB_SERVER_SOCKET':'tcp:remote:5037'}):
            with patch('subprocess.run', side_effect=AssertionError), self.assertRaises(usb.UsbError):
                usb.run_adb('adb', 'devices', '-l')
