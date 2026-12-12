import errno
import fcntl
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tempfile
import time
import uuid
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path


SEED_WELCOME_DIGESTS = {
    "ea7eecc8c6ef7c60ecf500e6ad6813dcf294ed29f63d438537b9e585e5d71486",
    "3703b5a5f378d650396373788ebb9d9e9e1f538f9b1b9af450c34519ce3b885e",
}
DIGEST = re.compile("[0-9a-f]{64}")


class ChangedGame(Exception):
    pass


class WelcomeScript(HTMLParser):
    def __init__(self):
        super().__init__()
        self.present = False

    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("src") in {"welcome.js", "./welcome.js"}:
            self.present = True


@dataclass(frozen=True)
class GameTree:
    revision: str
    digest: str
    checkpointable: bool


def identity(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def path_info(path):
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def scan_game(root, target=None):
    # ponytail: hash the whole tree to detect stale previews; cache file digests if large games make this too slow.
    revisions = hashlib.sha256()
    contents = hashlib.sha256()
    entry_point = None
    welcome_digest = None
    supported = True

    def record(name, kind, info, file_digest=None):
        revisions.update(json.dumps((name, identity(info))).encode("ascii"))
        contents.update(json.dumps((name, kind, file_digest)).encode("ascii"))

    def unchanged(before, after):
        if after is None or identity(before) != identity(after):
            raise ChangedGame()

    def walk(fd, prefix, info, destination):
        nonlocal entry_point, welcome_digest, supported
        unchanged(info, os.fstat(fd))
        record(prefix, "directory", info)
        if destination is not None:
            destination.mkdir()

        for name in sorted(os.listdir(fd)):
            rel = f"{prefix}/{name}" if prefix else name
            child = os.stat(name, dir_fd=fd, follow_symlinks=False)
            copy = destination / name if destination is not None else None
            if stat.S_ISDIR(child.st_mode):
                child_fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                try:
                    walk(child_fd, rel, child, copy)
                finally:
                    os.close(child_fd)
            elif stat.S_ISREG(child.st_mode):
                digest = hashlib.sha256()
                chunks = [] if rel == "index.html" else None
                child_fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
                with os.fdopen(child_fd, "rb") as source:
                    unchanged(child, os.fstat(source.fileno()))
                    output = copy.open("wb") if copy is not None else None
                    try:
                        for chunk in iter(lambda: source.read(1024 * 1024), b""):
                            digest.update(chunk)
                            if output is not None:
                                output.write(chunk)
                            if chunks is not None:
                                chunks.append(chunk)
                    finally:
                        if output is not None:
                            output.close()
                    unchanged(child, os.fstat(source.fileno()))

                file_digest = digest.hexdigest()
                record(rel, "file", child, file_digest)
                if chunks is not None:
                    entry_point = b"".join(chunks)
                if rel == "welcome.js":
                    welcome_digest = file_digest
            else:
                supported = False
                record(rel, "unsupported", child)

        unchanged(info, os.fstat(fd))

    try:
        root_info = path_info(root)
        if root_info is not None and stat.S_ISDIR(root_info.st_mode):
            root_fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                walk(root_fd, "", root_info, target)
            finally:
                os.close(root_fd)
            unchanged(root_info, path_info(root))
        elif root_info is not None:
            record("", "unsupported", root_info)
    except OSError as error:
        if error.errno in {errno.ENOENT, errno.ENOTDIR, errno.ELOOP}:
            raise ChangedGame() from error
        raise

    seed = False
    if entry_point is not None and welcome_digest in SEED_WELCOME_DIGESTS:
        parser = WelcomeScript()
        parser.feed(entry_point.decode("utf-8", errors="replace"))
        seed = parser.present

    revisions.update(contents.digest())
    return GameTree(revisions.hexdigest(), contents.hexdigest(), supported and entry_point is not None and not seed)


def ensure_dir(path):
    path.mkdir(mode=0o700, exist_ok=True)
    if not stat.S_ISDIR(path.lstat().st_mode):
        raise ValueError(f"{path.name} must be a directory")


def discard(path):
    info = path_info(path)
    if info is not None and stat.S_ISDIR(info.st_mode):
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def is_share_id(value):
    try:
        return str(uuid.UUID(value, version=4)) == value
    except ValueError:
        return False


class GameVersions:
    def __init__(self, game):
        self.game = game
        self.root = game.parent / ".gamebox-versions"
        self.versions = self.root / "checkpoints"
        self.shared = self.root / "shared"
        self.history_file = self.root / "history.json"
        self.restore_work = self.root / "restore"
        self.lease_file = self.root / "write-lease.json"
        for directory in (self.root, self.versions, self.shared):
            ensure_dir(directory)

    def history(self):
        if not self.history_file.exists():
            return []
        history = json.loads(self.history_file.read_text())
        if (
            not isinstance(history, list)
            or len(history) > 2
            or not all(isinstance(digest, str) and DIGEST.fullmatch(digest) for digest in history)
            or len(set(history)) != len(history)
        ):
            raise ValueError("Invalid checkpoint history")
        return history

    def write_history(self, history):
        pending = self.history_file.with_suffix(".tmp")
        pending.write_text(json.dumps(history))
        pending.replace(self.history_file)

    def has_version(self, digest):
        info = path_info(self.versions / digest)
        return info is not None and stat.S_ISDIR(info.st_mode)

    def share_id(self):
        shares = list(self.shared.iterdir())
        if not shares:
            return None
        if len(shares) != 1 or not is_share_id(shares[0].name) or not stat.S_ISDIR(shares[0].lstat().st_mode):
            raise ValueError("Invalid shared game")
        return shares[0].name

    def public(self, key):
        info = path_info(self.shared / key) if is_share_id(key) else None
        return {"status": "ok" if info is not None and stat.S_ISDIR(info.st_mode) else "unavailable"}

    def writer(self):
        if self.lease_file.exists():
            lease = json.loads(self.lease_file.read_text())
            if lease["expires"] > time.time():
                return lease["owner"]
        return None

    def write_lease(self, command, key, ttl):
        if not is_share_id(key):
            return {"status": "unavailable"}
        owner = self.writer()
        if owner is not None and owner != key:
            return {"status": "busy"}
        if command == "release-write":
            self.lease_file.unlink(missing_ok=True)
            return {"status": "ok"}

        duration = int(ttl)
        if not 60 <= duration <= 1200:
            raise ValueError("Write lease duration is out of range")
        self.recover_restore()
        pending = self.lease_file.with_suffix(".tmp")
        pending.write_text(json.dumps({"owner": key, "expires": time.time() + duration}))
        pending.replace(self.lease_file)
        return {"status": "ok"}

    def restore_target(self, live, history):
        for digest in history:
            if digest != live.digest and self.has_version(digest):
                return digest
        return None

    def status(self, live=None, history=None):
        live = scan_game(self.game) if live is None else live
        history = self.history() if history is None else history
        return {
            "status": "ok",
            "versions": {
                "revision": live.revision,
                "canRestore": self.restore_target(live, history) is not None,
                "canPublish": live.checkpointable and live.digest in history and self.has_version(live.digest),
                "shareId": self.share_id(),
                "checkpointable": live.checkpointable,
            },
        }

    def recover_restore(self):
        journal = self.restore_work / "target"
        staged = self.restore_work / "new"
        original = self.restore_work / "old"
        if journal.exists():
            if path_info(staged) is None:
                if path_info(self.game) is None:
                    raise ValueError("Missing restored game")
                target = journal.read_text()
                history = self.history()
                self.write_history(history[history.index(target):])
            elif path_info(original) is not None:
                if path_info(self.game) is not None:
                    raise ValueError("Game directory was replaced during restore")
                original.replace(self.game)
            journal.unlink()
        discard(self.restore_work)

    def prune(self, history):
        for checkpoint in self.versions.iterdir():
            if checkpoint.name not in history:
                discard(checkpoint)

    def copy_version(self, digest, destination):
        copied = scan_game(self.versions / digest, destination)
        if not copied.checkpointable or copied.digest != digest:
            raise ValueError("Stored checkpoint no longer matches its files")

    def confirm(self, live, history):
        if not live.checkpointable:
            return {"status": "unavailable"}
        if not self.has_version(live.digest):
            with tempfile.TemporaryDirectory(dir=self.root) as work:
                staged = Path(work) / "game"
                copied = scan_game(self.game, staged)
                if copied != live or scan_game(self.game).revision != live.revision:
                    return {"status": "stale"}
                staged.replace(self.versions / live.digest)
        updated = [live.digest, *(digest for digest in history if digest != live.digest)][:2]
        if updated != history:
            self.write_history(updated)
        self.prune(updated)
        return self.status(live, updated)

    def restore(self, live, history):
        target = self.restore_target(live, history)
        if target is None:
            return {"status": "unavailable"}

        self.restore_work.mkdir()
        staged = self.restore_work / "new"
        original = self.restore_work / "old"
        self.copy_version(target, staged)
        if scan_game(self.game).revision != live.revision:
            discard(self.restore_work)
            return {"status": "stale"}

        (self.restore_work / "target").write_text(target)
        try:
            if path_info(self.game) is not None:
                self.game.replace(original)
            staged.replace(self.game)
        finally:
            # A later command can also complete this after a killed process.
            self.recover_restore()

        updated = self.history()
        self.prune(updated)
        return self.status(history=updated)

    def publish(self, live, history):
        status = self.status(live, history)
        if status["versions"]["shareId"] is not None:
            return status
        if not status["versions"]["canPublish"]:
            return {"status": "unavailable"}

        with tempfile.TemporaryDirectory(dir=self.root) as work:
            staged = Path(work) / "game"
            self.copy_version(live.digest, staged)
            if scan_game(self.game).revision != live.revision:
                return {"status": "stale"}
            staged.replace(self.shared / str(uuid.uuid4()))
        return self.status(live, history)

    def run(self, command, key, ttl):
        if command in {"claim-write", "release-write"}:
            return self.write_lease(command, key, ttl)

        if command == "revoke":
            if not is_share_id(key) or self.share_id() != key:
                return {"status": "unavailable"}
            with tempfile.TemporaryDirectory(dir=self.root) as work:
                (self.shared / key).replace(Path(work) / key)
            if self.writer() is None:
                try:
                    return self.status()
                except ChangedGame:
                    pass
            return {"status": "ok"}

        if command == "status":
            self.recover_restore()
            return self.status()
        if command not in {"confirm", "restore", "publish"}:
            raise ValueError("Invalid version command")
        if self.writer() is not None:
            return {"status": "busy"}

        self.recover_restore()
        live = scan_game(self.game)
        if live.revision != key:
            return {"status": "stale"}
        history = self.history()
        if command == "confirm":
            return self.confirm(live, history)
        if command == "restore":
            return self.restore(live, history)
        return self.publish(live, history)


def main():
    game, command, *args = sys.argv[1:]
    versions = GameVersions(Path(game))
    key = args[0] if args else ""
    if command == "public":
        result = versions.public(key)
    else:
        ttl = args[1] if len(args) > 1 else "300"
        with (versions.root / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            try:
                result = versions.run(command, key, ttl)
            except ChangedGame:
                result = {"status": "stale"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
