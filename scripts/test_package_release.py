import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from package_release import make_zip


class PackageReleaseTest(unittest.TestCase):
    def test_contains_complete_dist_and_readme(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            dist = root / "dist"
            (dist / "assets" / "styles").mkdir(parents=True)
            (dist / "index.html").write_bytes(b"<html></html>")
            source_js = b"export const ready = true;"
            (dist / "assets" / "editor.js").write_bytes(source_js)
            (dist / "assets" / "styles" / "print.css").write_bytes(b"@page { size: A4; }")
            readme = root / "README.md"
            readme.write_bytes("Instruções de execução".encode())
            (root / "source.ts").write_bytes(b"// Development source")
            output = root / "release" / "music-map-studio-v1.zip"

            self.assertEqual(make_zip(dist, readme, output), output)

            with ZipFile(output) as archive:
                self.assertEqual(
                    {name: archive.read(name) for name in archive.namelist()},
                    {
                        "dist/index.html": b"<html></html>",
                        "dist/assets/editor.js": source_js,
                        "dist/assets/styles/print.css": b"@page { size: A4; }",
                        "README.md": "Instruções de execução".encode(),
                    },
                )

    def test_missing_index_rejects_package(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            dist = root / "dist"
            dist.mkdir()
            (dist / "editor.js").write_bytes(b"export const ready = true;")
            readme = root / "README.md"
            readme.write_bytes(b"How to start")
            output = root / "release" / "music-map-studio-v1.zip"

            with self.assertRaisesRegex(FileNotFoundError, r"dist[\\/]index\.html"):
                make_zip(dist, readme, output)

            self.assertFalse(output.exists())
