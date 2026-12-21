import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import manage


class PreviewTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        space = patch.object(manage.shutil, "disk_usage")
        self.addCleanup(space.stop)
        self.disk = space.start().return_value
        self.disk.free = 10 * 1024**3
        mock = patch.object(manage, "compose")
        self.addCleanup(mock.stop)
        self.compose = mock.start()
        self.compose.side_effect = lambda name, *args: name + "|ab12" if args[0] == "exec" else ""

    def call(self, cmd):
        return manage.manage(cmd, self.root, time.time())

    def test_isolation_refresh_and_close(self):
        first = self.call("create 1")
        other = self.call("create 11")
        self.assertNotEqual(first["url"], other["url"])
        self.assertEqual(self.call("refresh 1"), {**first, "created": False})
        self.assertEqual(self.call("create 1"), {**first, "created": False})
        self.call("close 1")
        self.call("close 1")
        self.assertEqual(self.call("refresh 11")["url"], other["url"])
        with self.assertRaises(SystemExit):
            self.call("refresh 1")
        self.assertNotEqual(self.call("create 1")["url"], first["url"])

    def test_low_disk_blocks_new_previews_but_allows_cleanup(self):
        self.call("create 1")
        self.disk.free = 4 * 1024**3
        with self.assertRaises(SystemExit):
            self.call("create 2")
        self.call("close 1")
        self.assertEqual(list(self.root.iterdir()), [])

    def test_cap_and_expiry(self):
        for number in [1, 2, 3]:
            self.call(f"create {number}")
        with self.assertRaises(SystemExit):
            self.call("create 4")
        old = next(self.root.glob("pr-2-*"))
        os.utime(old, (0, 0))
        self.call("gc")
        self.assertFalse(old.exists())
        self.assertTrue(self.call("create 4")["created"])
        self.assertEqual(len(list(self.root.iterdir())), 3)

    def test_bad_requests_never_touch_docker(self):
        for cmd in ["", "close 0", "create 01", "create 1\n", "close -1", "create 1;id", "close prod"]:
            with self.assertRaises(SystemExit):
                self.call(cmd)
        self.compose.assert_not_called()

    def test_failed_creation_releases_slot(self):
        self.compose.side_effect = [RuntimeError(), ""]
        with self.assertRaises(RuntimeError):
            self.call("create 3")
        self.assertEqual(list(self.root.iterdir()), [])
