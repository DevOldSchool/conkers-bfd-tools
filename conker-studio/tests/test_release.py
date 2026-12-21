"""Release input checks use a small disposable Git tree with no game data."""

from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

from scripts.release_source import archive_source, release_version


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

    def test_untracked_files_stay_out(self):
        self.snapshot()
        (self.studio / "scratch.txt").write_text("local")
        archive_source(self.studio, "0.1.0")
        with tarfile.open(next((self.studio / "packages").glob("*.tar.gz"))) as archive:
            names = archive.getnames()
            self.assertTrue(any(n.endswith("/Cargo.toml") for n in names))
            self.assertFalse(any(n.endswith("/scratch.txt") for n in names))

    def test_tracked_local_data_blocks_packaging(self):
        (self.studio / "fixture.cstudio").write_text("{}")
        self.snapshot()
        with self.assertRaisesRegex(ValueError, "fixture.cstudio"):
            archive_source(self.studio, "0.1.0")
