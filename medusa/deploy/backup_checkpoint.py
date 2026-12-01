#!/usr/bin/env python3
"""Root-only PG17 checkpoint. No proof.json means NOT verified; never drop a DB by prefix.

Usage: python3 -I -B backup_checkpoint.py --release /opt/myfy/releases/merged-0123456789ab
Requires the local Docker socket, Debian pgvector image and noninteractive local PG socket auth.
Archives contain private production data. Never copy them to the repository or an evidence report.
"""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys


HOST_ROOT = Path("/")
ROOT_UID = 0
SOURCE = "myfy"
GIB = 1024**3
DOCKER = ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"]
PG = ["--host=/var/run/postgresql", "--port=5432", "--username=myfy", "--no-password"]
TABLES = tuple("user auth_identity provider_identity store region sales_channel product product_variant customer cart order payment_collection".split())
TABLE_SQL = ",".join("'" + name + "'" for name in TABLES)
SIZE_SQL = """SELECT CASE WHEN current_database()='myfy' AND current_user='myfy'
 AND current_setting('server_version_num')::int / 10000 = 17 AND NOT pg_is_in_recovery()
 AND current_setting('data_directory')='/var/lib/postgresql/data'
 THEN pg_database_size(current_database()) ELSE 0 END"""


class Refused(Exception):
    """Message is a fixed, public reason code, never a subprocess or OS error string."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def private_file(path):
    return os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb")


def sync_directory(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


@contextmanager
def locked_release(raw):
    require(sys.platform == "linux" and os.geteuid() == ROOT_UID, "linux_root_required")
    require(re.fullmatch(r"/opt/myfy/releases/merged-[0-9a-f]{12}/?", raw), "invalid_release_path")
    import fcntl

    path = HOST_ROOT
    for component in Path(raw).parts[1:]:
        path = path / component
        info = path.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == ROOT_UID and not info.st_mode & 0o022,
                "unsafe_release_path")
    require(stat.S_IMODE(info.st_mode) == 0o700, "release_must_be_0700")
    descriptor = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield path
    finally:
        os.close(descriptor)


def docker(args, seconds, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE):
    result = subprocess.run(DOCKER + args, stdin=stdin, stdout=stdout, stderr=subprocess.DEVNULL,
                            timeout=seconds + 10, env={"HOME": "/nonexistent", "PATH": "/usr/bin:/bin", "LC_ALL": "C"})
    require(result.returncode == 0, "command_timeout" if result.returncode == 124 else "command_failed")
    return (result.stdout or b"").strip()


class Cluster:
    def __init__(self, drill):
        require(re.fullmatch(r"myfy_drill_[0-9a-f]{32}", drill), "invalid_drill_name")
        self.drill = drill
        container = docker(["ps", "--no-trunc", "--quiet", "--filter", "label=com.docker.compose.project=medusa",
                            "--filter", "label=com.docker.compose.service=postgres"], 15)
        require(re.fullmatch(rb"[0-9a-f]{64}", container), "expected_one_running_postgres")
        self.container = container.decode("ascii")

    def exec(self, command, seconds=20, readonly=False, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE):
        options = f"PGOPTIONS=-c lock_timeout=5000 -c statement_timeout={seconds * 1000} -c search_path=pg_catalog"
        if readonly:
            options += " -c default_transaction_read_only=on"
        args = ["exec", "--user", "postgres"] + ([] if stdin == subprocess.DEVNULL else ["-i"])
        return docker(args + [self.container, "env", "-i", "PATH=/usr/lib/postgresql/17/bin:/usr/bin:/bin", "LC_ALL=C",
                              "PGCONNECT_TIMEOUT=5", "PGPASSFILE=/dev/null", "PGAPPNAME=myfy_backup_checkpoint", options,
                              "timeout", "--kill-after=3s", f"{seconds}s"] + command, seconds, stdin, stdout)

    def sql(self, database, query, readonly=True):
        require(database in (SOURCE, "postgres", self.drill) and (readonly or database == "postgres"), "invalid_sql_target")
        return self.exec(["psql", *PG, "--dbname=" + database, "-X", "-qAt", "--set=ON_ERROR_STOP=1", "--command", query],
                         readonly=readonly)

    def oid(self):
        return self.sql("postgres", f"SELECT CASE WHEN datdba=current_user::regrole THEN oid::text ELSE 'other_owner' END "
                                    f"FROM pg_catalog.pg_database WHERE datname='{self.drill}'")

    def pgdata_free(self):
        fields = self.exec(["df", "-B1", "--output=avail", "/var/lib/postgresql/data"]).split()
        require(len(fields) == 2 and fields[0] == b"Avail" and fields[1].isdigit(), "unrecognized_pgdata_capacity")
        return int(fields[1])

    def restore(self, file):
        self.exec(["pg_restore", *PG, "--dbname=" + self.drill, "--single-transaction", "--exit-on-error", "--no-tablespaces"],
                  seconds=900, stdin=file, stdout=subprocess.DEVNULL)

    def verify(self, oid):
        query = f"""WITH admins AS (
          SELECT id,email FROM public."user" WHERE deleted_at IS NULL
        ), identities AS (
          SELECT id,app_metadata->>'user_id' AS user_id FROM public.auth_identity
          WHERE deleted_at IS NULL AND NULLIF(app_metadata->>'user_id','') IS NOT NULL
        ), links AS (
          SELECT admins.email, provider.entity_id, provider.provider_metadata->>'password' AS credential
          FROM admins JOIN identities ON identities.user_id=admins.id
          JOIN public.provider_identity provider ON provider.auth_identity_id=identities.id
          WHERE provider.deleted_at IS NULL AND provider.provider='emailpass'
        ) SELECT current_database()='{self.drill}' AND current_user='myfy'
          AND (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database())={int(oid)},
          (SELECT count(*) FROM pg_catalog.pg_class relation
           JOIN pg_catalog.pg_namespace namespace ON namespace.oid=relation.relnamespace
           JOIN pg_catalog.pg_attribute column_id ON column_id.attrelid=relation.oid
           WHERE namespace.nspname='public' AND relation.relkind IN ('r','p')
           AND relation.relname IN ({TABLE_SQL}) AND column_id.attname='id' AND NOT column_id.attisdropped)={len(TABLES)}
          AND EXISTS (SELECT 1 FROM public.product WHERE deleted_at IS NULL)
          AND EXISTS (SELECT 1 FROM public.sales_channel WHERE deleted_at IS NULL),
          (SELECT count(*)=1 FROM admins) AND (SELECT count(*)=1 FROM identities)
          AND (SELECT count(*)=1 AND bool_and(email=entity_id AND COALESCE(credential,'')<>'') FROM links)"""
        require(self.sql(self.drill, query) == b"t|t|t", "restored_invariants_failed")


def archive_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        require(file.read(5) == b"PGDMP", "not_a_custom_archive")
        file.seek(0)
        for chunk in iter(lambda: file.read(1024**2), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_toc(listing):
    entries = {(kind.decode("ascii"), name.decode("ascii")) for kind, name in re.findall(
        rb"(?m)^\d+;\s+\d+\s+\d+\s+(TABLE(?: DATA)?) public ([a-z_]+) [^\r\n]+$", listing)}
    require(all((kind, name) in entries for kind in ("TABLE", "TABLE DATA") for name in TABLES), "missing_archive_tables")


def write_json(path, state):
    with private_file(path) as file:
        file.write((json.dumps(state, sort_keys=True) + "\n").encode("ascii"))
        file.flush()
        os.fsync(file.fileno())


def run_drill(cluster, staged, state):
    drill = cluster.drill
    state["step"] = "create"
    require(not cluster.oid(), "drill_database_already_exists")
    state["cleanup"] = "creation_unconfirmed_no_drop"
    cluster.sql("postgres", f'CREATE DATABASE "{drill}" WITH TEMPLATE template0 OWNER myfy ALLOW_CONNECTIONS false', False)
    oid = cluster.oid()
    require(re.fullmatch(rb"[1-9][0-9]{0,9}", oid), "new_database_identity_unconfirmed")
    state.update(drill_oid=int(oid), cleanup="manual_review_required")
    try:
        state["step"] = "isolate"
        cluster.sql("postgres", f'BEGIN; REVOKE ALL PRIVILEGES ON DATABASE "{drill}" FROM PUBLIC; '
                                f'ALTER DATABASE "{drill}" ALLOW_CONNECTIONS true; COMMIT', False)
        state["step"] = "restore"
        require(cluster.oid() == oid, "drill_identity_changed")
        with staged.open("rb") as file:
            cluster.restore(file)
        state["step"] = "verify"
        cluster.verify(oid)
    finally:
        previous_step, state["step"] = state["step"], "cleanup"
        require(cluster.oid() == oid, "drill_identity_changed_no_drop")
        cluster.sql("postgres", f'DROP DATABASE "{drill}" WITH (FORCE)', False)
        require(not cluster.oid(), "drill_removal_unconfirmed")
        state.update(cleanup="removed", step=previous_step)


def checkpoint(path, state):
    token = secrets.token_hex(16)
    require(re.fullmatch(r"[0-9a-f]{32}", token), "invalid_run_id")
    directory = path / ("checkpoint-" + token)
    directory.mkdir(mode=0o700)
    state.update(checkpoint=directory.name, drill_database="myfy_drill_" + token, archive_state="absent")
    try:
        sync_directory(path)
        state["step"] = "discover"
        cluster = Cluster(state["drill_database"])
        state["step"] = "capacity"
        size = cluster.sql(SOURCE, SIZE_SQL)
        require(size.isdigit() and int(size) > 0, "unexpected_source_or_size")
        size = int(size)
        require(shutil.disk_usage(directory).free >= size * 2 + GIB, "insufficient_archive_space")
        require(cluster.pgdata_free() >= size * 2 + GIB, "insufficient_pgdata_space")
        state["step"] = "dump"
        staged = directory / "myfy.dump.unverified"
        with private_file(staged) as file:
            state["archive_state"] = "partial_unverified"
            cluster.exec(["pg_dump", *PG, "--dbname=myfy", "-Fc", "--lock-wait-timeout=5s"], 600, readonly=True, stdout=file)
            file.flush()
            os.fsync(file.fileno())
        sync_directory(directory)
        state.update(step="archive", archive_state="unverified")
        digest = archive_hash(staged)
        with staged.open("rb") as file:
            check_toc(cluster.exec(["pg_restore", "--list"], 60, stdin=file))
        state["step"] = "restore_capacity"
        require(cluster.pgdata_free() >= size * 2 + GIB, "insufficient_pgdata_space")
        run_drill(cluster, staged, state)
        state["step"] = "publish"
        require(archive_hash(staged) == digest, "archive_changed")
        proof = dict(state, status="verified", step="complete", archive_state="verified", archive="myfy.dump",
                     archive_sha256=digest, archive_bytes=staged.stat().st_size, critical_tables=TABLES,
                     admin_emailpass_link=True, verified_at_utc=datetime.now(timezone.utc).isoformat())
        write_json(directory / "proof.pending", proof)
        os.link(staged, directory / "myfy.dump")
        sync_directory(directory)
        os.link(directory / "proof.pending", directory / "proof.json")
        try:
            (directory / "proof.pending").unlink()
            staged.unlink()
            sync_directory(directory)
        except BaseException:
            (directory / "proof.json").unlink()
            raise
        state.update(proof)
    except (Refused, OSError, subprocess.TimeoutExpired, KeyboardInterrupt) as error:
        mark_failure(state, error)
        try:
            write_json(directory / "failure.json", state)
        except OSError:
            pass
        raise


def mark_failure(state, error):
    if isinstance(error, Refused):
        reason = str(error)
    elif isinstance(error, KeyboardInterrupt):
        reason = "interrupted"
    elif isinstance(error, subprocess.TimeoutExpired):
        reason = "command_timeout"
    elif isinstance(error, BlockingIOError):
        reason = "another_checkpoint_running"
    else:
        reason = "os_error_" + str(error.errno)
    state.update(status="failed", reason=reason)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Create a private backup and verify it in a new disposable PG17 database.")
    parser.add_argument("--release", required=True, metavar="/opt/myfy/releases/merged-<12hex>")
    raw = parser.parse_args(argv).release
    state = {"status": "failed", "step": "release", "cleanup": "not_created"}
    previous_mask = os.umask(0o077)
    try:
        with locked_release(raw) as path:
            state.update(release=path.name, step="checkpoint_directory")
            checkpoint(path, state)
    except (Refused, OSError, subprocess.TimeoutExpired, KeyboardInterrupt) as error:
        mark_failure(state, error)
    finally:
        os.umask(previous_mask)
    print(json.dumps(state, sort_keys=True), flush=True)
    return 0 if state["status"] == "verified" else 1


if __name__ == "__main__":
    def interrupt(signum, frame):
        raise KeyboardInterrupt

    if sys.platform == "linux":
        signal.signal(signal.SIGTERM, interrupt)
        signal.signal(signal.SIGHUP, interrupt)
    sys.exit(main())
