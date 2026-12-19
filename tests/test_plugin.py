import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import packaging.build_plugin as build_plugin

class PluginPackageTests(unittest.TestCase):
    def test_manifest_declares_adapter_boundary(self):
        manifest = json.loads((build_plugin.ROOT / "orca-plugin.json").read_text())
        self.assertEqual(manifest["manifestType"], "orca-adapter")
        self.assertEqual(manifest["entry"]["kind"], "webview")
        self.assertEqual(manifest["entry"]["sidebar"]["location"], "right")

    def test_build_contains_manifest_and_declared_files(self):
        with tempfile.TemporaryDirectory() as directory:
            output = build_plugin.build(Path(directory) / "panel.zip")
            with ZipFile(output) as archive:
                names = set(archive.namelist())
            manifest = json.loads((build_plugin.ROOT / "orca-plugin.json").read_text())
            self.assertEqual(names, {"orca-plugin.json", *manifest["files"]})

if __name__ == "__main__":
    unittest.main()
