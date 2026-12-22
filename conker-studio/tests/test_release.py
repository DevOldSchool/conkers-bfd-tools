"""Release input checks use a small disposable Git tree with no game data."""

from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

from scripts.notices import rust_texts
from scripts.release_source import archive_source, release_version


def fixture_decoder(archive, prefix):
    archive.addfile(tarfile.TarInfo(f"{prefix}/mpg123-source/Makefile"))


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.studio = Path(folder.name) / "conker-studio"
        self.native = self.studio / "src-tauri"
        self.native.mkdir(parents=True)
        (self.native / "tauri.conf.json").write_text('{"version":"0.1.0"}')
        (self.native / "Cargo.toml").write_text('[package]\nversion="0.1.0"\n')

    def test_version(self):
        self.assertEqual(release_version(self.studio, "refs/tags/v0.1.0", False), "0.1.0")
        self.assertEqual(release_version(self.studio, "refs/heads/main", True), "0.1.0")
        with self.assertRaisesRegex(ValueError, "tag"):
            release_version(self.studio, "refs/tags/v0.2.0", False)
        with self.assertRaisesRegex(ValueError, "main"):
            release_version(self.studio, "refs/heads/test", True)
        (self.native / "Cargo.toml").write_text('[package]\nversion="0.2.0"\n')
        with self.assertRaisesRegex(ValueError, "differ"):
            release_version(self.studio, "refs/heads/main", False)

    def snapshot(self):
        for name in ("LICENSE", "README.md", "AGENTS.md", ".gitignore",
                     "SECURITY.md", ".github/scripts/check_tree.py",
                     ".gitattributes", ".github/workflows/ci.yml", ".github/workflows/release.yml"):
            path = self.studio.parent / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        for args in [
            ["init", "-q"],
            ["add", "."],
            ["-c", "user.name=CI", "-c", "user.email=ci@example.invalid",
             "commit", "-qm", "Fixture", "--no-gpg-sign"],
        ]:
            subprocess.run(["git", *args], cwd=self.studio.parent, check=True)

    def test_decoder_failure_leaves_no_download(self):
        self.snapshot()

        def unavailable(*_):
            raise ValueError("Decoder unavailable")

        with self.assertRaisesRegex(ValueError, "unavailable"):
            archive_source(self.studio, "0.1.0", decoder=unavailable)
        self.assertFalse(list((self.studio / "packages").iterdir()))

    def test_untracked_files_stay_out(self):
        self.snapshot()
        (self.studio / "scratch.txt").write_text("local")
        archive_source(self.studio, "0.1.0", decoder=fixture_decoder)
        with tarfile.open(next((self.studio / "packages").glob("*.tar.gz"))) as archive:
            names = archive.getnames()
            self.assertTrue(any(name.endswith("/Cargo.toml") for name in names))
            self.assertFalse(any(name.endswith("/scratch.txt") for name in names))
            self.assertIn("Conker-Studio-0.1.0/mpg123-source/Makefile", names)
            self.assertIn("Conker-Studio-0.1.0/SECURITY.md", names)
            self.assertIn("Conker-Studio-0.1.0/.github/scripts/check_tree.py", names)

    def test_unreviewed_screenshot_blocks_packaging(self):
        folder = self.studio / "docs/screenshots"
        folder.mkdir(parents=True)
        for name in ("models.png", "private.png"):
            (folder / name).write_bytes(b"\x89PNG\r\n\x1a\n")
        self.snapshot()
        with self.assertRaisesRegex(ValueError, "private.png"):
            archive_source(self.studio, "0.1.0", decoder=fixture_decoder)

    def test_wrong_screenshot_format_blocks_packaging(self):
        path = self.studio / "docs/screenshots/audio.png"
        path.parent.mkdir(parents=True)
        path.write_bytes(b"local data")
        self.snapshot()
        with self.assertRaisesRegex(ValueError, "Invalid screenshot"):
            archive_source(self.studio, "0.1.0", decoder=fixture_decoder)

    def test_tracked_local_data_blocks_packaging(self):
        (self.studio / "fixture.cstudio").write_text("{}")
        self.snapshot()
        with self.assertRaisesRegex(ValueError, "fixture.cstudio"):
            archive_source(self.studio, "0.1.0", decoder=fixture_decoder)


class DecoderSourceTest(unittest.TestCase):
    def test_wrong_digest_rejected(self):
        from scripts.mpg123_source import checked
        with self.assertRaisesRegex(ValueError, "decoder"):
            checked(b"unexpected", "0" * 64, "decoder")

    def test_source_kit_contains_relink_inputs(self):
        import io
        from unittest.mock import patch
        from scripts import mpg123_source as kit

        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode="w:gz") as archive:
            member = tarfile.TarInfo(f"mpg123-{kit.LIBRARY}/COPYING")
            member.size = 4
            archive.addfile(member, io.BytesIO(b"LGPL"))
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(kit, "verify_decoder", return_value={"Makefile": "digest"}),
            patch.object(kit, "fetch", side_effect=[data.getvalue(), b"wrapper"]),
        ):
            with tarfile.open(Path(folder) / "kit.tar.gz", "w:gz") as archive:
                kit.add_decoder(archive, "Conker-Studio-0.1.0")
            with tarfile.open(next(Path(folder).glob("*.tar.gz"))) as archive:
                prefix = "Conker-Studio-0.1.0/mpg123-source/"
                self.assertEqual(archive.extractfile(prefix + "modules/mpg123/COPYING").read(), b"LGPL")
                self.assertEqual(archive.extractfile(prefix + "Makefile").read(), b"wrapper")

class LicenseNoticeTest(unittest.TestCase):
    def test_keep_copyright_and_permission_but_omit_optional_contacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "AUTHORS").write_text("An author <author@example.invalid>")
            (folder / "LICENSE").write_text(
                "Copyright 2020 A. Writer <author@example.invalid> and contributors\n"
                "Permission to use this software.\nOther contact <other@example.invalid>"
            )
            self.assertEqual(rust_texts("dbus", folder), [
                "Copyright 2020 A. Writer and contributors\n"
                "Permission to use this software.\nOther contact <other@example.invalid>"
            ])
            self.assertEqual(rust_texts("other", folder), [(folder / "LICENSE").read_text()])

    def test_r_efi_preserves_terms_and_rejects_unrecognized_footer(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            terms = "LICENSE: MIT\nCOPYRIGHT: (ordered alphabetically)\nCopyright 2020 Example\n"
            authors = folder / "AUTHORS"
            authors.write_text(terms + "\nAUTHORS: (ordered alphabetically)\nA. Writer <a@example.invalid>")
            self.assertEqual(rust_texts("r-efi", folder), [terms])
            authors.write_text(authors.read_text() + "\nAdditional terms")
            with self.assertRaisesRegex(ValueError, "Review r-efi"):
                rust_texts("r-efi", folder)
