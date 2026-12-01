"""Offline Linux tests: python3 -B -m unittest discover -s medusa/deploy -p test_backup_checkpoint.py."""

import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import backup_checkpoint as backup


RELEASE = "/opt/myfy/releases/merged-0123456789ab"
TOKEN = "deadbeef" * 4
DRILL = "myfy_drill_" + TOKEN
CID = "a" * 64
ARCHIVE = b"PGDMP\x01\x10\x00synthetic-private-content"
PRIVATE = b"do-not-print-fixture@example.invalid"
TABLES = set("user auth_identity provider_identity store region sales_channel product product_variant customer cart order payment_collection".split())


class FakeDocker:
    def __init__(self):
        self.calls = []
        self.dbs = {}
        self.ids = CID
        self.archive = ARCHIVE
        self.missing = None
        self.verdict = b"t|t|t"
        self.free = 64 * 1024**3
        self.failure = None
        self.replace_on_check = False
        self.read_inputs = []
        self.verify_sql = ""

    def __call__(self, argv, *, stdin, stdout, stderr, env, timeout, **kwargs):
        assert not kwargs.get("shell") and stderr == subprocess.DEVNULL and 0 < timeout <= 1900
        assert argv[:3] == ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"]
        assert "DOCKER_HOST" not in env
        output = b""
        if argv[3] == "ps":
            assert "--no-trunc" in argv and "label=com.docker.compose.project=medusa" in argv
            assert "label=com.docker.compose.service=postgres" in argv
            step, output = "discover", self.ids.encode()
        else:
            assert argv[3] == "exec" and CID in argv and "timeout" in argv
            if "df" in argv:
                assert "/var/lib/postgresql/data" in argv
                step, output = "disk", f"Avail\n{self.free}\n".encode()
            elif "pg_dump" in argv:
                assert "-Fc" in argv and "--lock-wait-timeout=5s" in argv
                assert "--dbname=myfy" in argv and "--username=myfy" in argv
                assert any("default_transaction_read_only=on" in arg for arg in argv)
                step = "dump"
                stdout.write(self.archive)
            elif "pg_restore" in argv:
                assert "-i" in argv and stdin.read() == self.archive
                self.read_inputs.append(argv)
                if "--list" in argv:
                    step = "list"
                    output = b"; header: " + PRIVATE + b"\n" + b"\n".join(
                        f"17; 1259 17312 {kind} public {name} myfy".encode()
                        for kind in ("TABLE", "TABLE DATA") for name in TABLES
                        if (kind, name) != self.missing
                    )
                else:
                    assert "--dbname=" + DRILL in argv and DRILL in self.dbs
                    assert not ({"--create", "--clean", "--if-exists"} & set(argv))
                    assert {"--single-transaction", "--exit-on-error"} <= set(argv)
                    step = "restore"
            else:
                assert "psql" in argv and "--no-password" in argv
                assert "--host=/var/run/postgresql" in argv and "--port=5432" in argv
                database = next(arg.split("=", 1)[1] for arg in argv if arg.startswith("--dbname="))
                sql = argv[-1]
                if "pg_database_size" in sql:
                    assert database == "myfy" and any("default_transaction_read_only=on" in arg for arg in argv)
                    step, output = "size", b"8000000"
                elif "CREATE DATABASE" in sql:
                    assert database == "postgres" and DRILL in sql and "template0" in sql
                    assert "ALLOW_CONNECTIONS false" in sql
                    step = "create"
                    if DRILL in self.dbs:
                        return subprocess.CompletedProcess(argv, 1, b"", PRIVATE)
                    if self.failure != "create":
                        self.dbs[DRILL] = 13899
                elif "REVOKE" in sql:
                    assert database == "postgres" and DRILL in sql and "FROM PUBLIC" in sql
                    assert "ALLOW_CONNECTIONS true" in sql
                    step = "isolate"
                elif "DROP DATABASE" in sql:
                    assert database == "postgres" and DRILL in sql and self.dbs[DRILL] == 13899
                    step = "drop"
                    if self.failure != "drop":
                        del self.dbs[DRILL]
                elif "pg_catalog.pg_database" in sql and database == "postgres":
                    assert DRILL in sql
                    step, output = "oid", str(self.dbs.get(DRILL, "")).encode()
                else:
                    assert database == DRILL and DRILL in self.dbs and "provider_identity" in sql
                    assert any("default_transaction_read_only=on" in arg for arg in argv)
                    self.verify_sql = sql
                    step, output = "verify", self.verdict
                    if self.replace_on_check:
                        self.dbs[DRILL] = 25689
        self.calls.append(step)
        if self.failure == step + "_timeout":
            raise subprocess.TimeoutExpired(argv, timeout, output=PRIVATE)
        return subprocess.CompletedProcess(argv, int(self.failure == step), output + b"\n", PRIVATE)


@unittest.skipUnless(sys.platform == "linux", "POSIX directory ownership, locking and modes require Linux")
class CheckpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.host = Path(self.temp.name)
        self.release = self.host / RELEASE.lstrip("/")
        self.release.mkdir(parents=True, mode=0o700)
        self.directory = self.release / ("checkpoint-" + TOKEN)
        self.docker = FakeDocker()
        for mocker in (patch.object(backup, "HOST_ROOT", self.host),
                       patch.object(backup, "ROOT_UID", os.getuid()),
                       patch.object(backup.secrets, "token_hex", return_value=TOKEN),
                       patch.object(backup.subprocess, "run", side_effect=self.docker),
                       patch.object(backup.shutil, "disk_usage", return_value=type("Disk", (), {"free": 64 * 1024**3})())):
            mocker.start()
            self.addCleanup(mocker.stop)

    def run_cli(self, arg=RELEASE):
        output, errors = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            code = backup.main(["--release", arg])
        text = output.getvalue() + errors.getvalue()
        self.assertNotIn(PRIVATE.decode(), text)
        self.assertNotIn("synthetic-private-content", text)
        self.assertNotIn("Traceback", text)
        return code, json.loads(text)

    def test_verified_archive_and_proof_are_private_and_no_live_rows_compared(self):
        code, state = self.run_cli()
        self.assertEqual(code, 0, state)
        self.assertEqual(state["status"], "verified")
        self.assertEqual(state["cleanup"], "removed")
        self.assertEqual(state["archive_sha256"], hashlib.sha256(ARCHIVE).hexdigest())
        self.assertEqual(sorted(p.name for p in self.directory.iterdir()), ["myfy.dump", "proof.json"])
        self.assertEqual((self.directory / "myfy.dump").read_bytes(), ARCHIVE)
        self.assertEqual(stat.S_IMODE(self.directory.stat().st_mode), 0o700)
        for path in self.directory.iterdir():
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        proof = (self.directory / "proof.json").read_bytes()
        self.assertNotIn(PRIVATE, proof)
        self.assertEqual(json.loads(proof)["status"], "verified")
        self.assertEqual(set(json.loads(proof)["critical_tables"]), TABLES)
        steps = self.docker.calls
        self.assertLess(steps.index("list"), steps.index("create"))
        self.assertLess(steps.index("restore"), steps.index("verify"))
        self.assertLess(steps.index("verify"), steps.index("drop"))
        self.assertEqual(self.docker.dbs, {})
        self.assertEqual(len(self.docker.read_inputs), 2)

    def test_refuses_unsafe_paths_permissions_and_non_root(self):
        for value in ("/tmp/merged-0123456789ab", RELEASE + "/../merged-0123456789ab", RELEASE[:-1], RELEASE + "/child"):
            with self.subTest(value=value):
                self.assertNotEqual(self.run_cli(value)[0], 0)
        self.release.chmod(0o755)
        self.assertNotEqual(self.run_cli()[0], 0)
        self.release.chmod(0o700)
        with patch.object(backup.os, "geteuid", return_value=backup.ROOT_UID + 1):
            self.assertNotEqual(self.run_cli()[0], 0)
        self.release.rmdir()
        self.release.symlink_to(self.host, target_is_directory=True)
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertEqual(self.docker.calls, [])

    def test_existing_checkpoint_never_overwritten(self):
        self.directory.mkdir()
        previous = self.directory / "myfy.dump"
        previous.write_bytes(b"existing")
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertEqual(previous.read_bytes(), b"existing")
        self.assertEqual(list(self.directory.iterdir()), [previous])
        self.assertEqual(self.docker.calls, [])

    def test_user_umask_does_not_change_published_private_modes(self):
        previous_mask = os.umask(0o777)
        try:
            code, state = self.run_cli()
        finally:
            os.umask(previous_mask)
        self.assertEqual(code, 0, state)
        self.assertEqual(stat.S_IMODE(self.directory.stat().st_mode), 0o700)
        self.assertTrue(all(stat.S_IMODE(item.stat().st_mode) == 0o600 for item in self.directory.iterdir()))

    def test_duplicate_database_not_dropped_or_restored(self):
        self.docker.dbs[DRILL] = 40218
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertEqual(self.docker.dbs, {DRILL: 40218})
        self.assertNotIn("drop", self.docker.calls)
        self.assertNotIn("restore", self.docker.calls)
        self.assertFalse((self.directory / "proof.json").exists())

    def test_other_release_checkpoint_lock_never_writes(self):
        import fcntl
        descriptor = os.open(self.release.parent, os.O_DIRECTORY)
        try:
            fcntl.flock(descriptor, fcntl.LOCK_EX)
            code, state = self.run_cli()
            self.assertNotEqual(code, 0)
            self.assertEqual(state["reason"], "another_checkpoint_running")
            self.assertEqual(list(self.release.iterdir()), [])
            self.assertEqual(self.docker.calls, [])
        finally:
            os.close(descriptor)

    def test_create_acknowledgement_lost_never_drops_by_name(self):
        self.docker.failure = "create_timeout"
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["cleanup"], "creation_unconfirmed_no_drop")
        self.assertEqual(state["drill_database"], DRILL)
        self.assertNotIn("drop", self.docker.calls)

    def test_bad_archive_fails_before_database_creation(self):
        self.docker.archive = b"not an archive"
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertNotIn("create", self.docker.calls)

    def test_dump_failure_keeps_only_private_unverified_data_and_redacted_failure(self):
        self.docker.failure = "dump"
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["archive_state"], "partial_unverified")
        self.assertEqual(state["cleanup"], "not_created")
        failure = self.directory / "failure.json"
        self.assertEqual(json.loads(failure.read_bytes()), state)
        self.assertNotIn(PRIVATE, failure.read_bytes())
        self.assertEqual(stat.S_IMODE(failure.stat().st_mode), 0o600)
        self.assertFalse((self.directory / "myfy.dump").exists())
        self.assertNotIn("create", self.docker.calls)

    def test_toc_must_contain_critical_table_data_even_when_empty(self):
        self.docker.missing = ("TABLE DATA", "order")
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertNotIn("create", self.docker.calls)

    def test_ambiguous_container_stops_without_exec(self):
        self.docker.ids = CID + "\n" + "b" * 64
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertEqual(self.docker.calls, ["discover"])

    def test_host_and_pgdata_space_checked_before_dump(self):
        with patch.object(backup.shutil, "disk_usage", return_value=type("Disk", (), {"free": 11})()):
            self.assertNotEqual(self.run_cli()[0], 0)
        self.assertNotIn("dump", self.docker.calls)

    def test_pgdata_space_checked_before_dump(self):
        self.docker.free = 9
        self.assertNotEqual(self.run_cli()[0], 0)
        self.assertNotIn("dump", self.docker.calls)

    def test_restore_timeout_removes_only_created_drill_and_has_no_proof(self):
        self.docker.failure = "restore_timeout"
        self.docker.dbs["myfy"] = 16384
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["cleanup"], "removed")
        self.assertEqual(state["step"], "restore")
        self.assertEqual(self.docker.dbs, {"myfy": 16384})
        self.assertFalse((self.directory / "proof.json").exists())
        self.assertFalse((self.directory / "myfy.dump").exists())

    def test_wrong_restored_identity_is_not_a_valid_checkpoint(self):
        self.docker.verdict = b"t|t|f"
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["step"], "verify")
        self.assertEqual(self.docker.dbs, {})
        self.assertFalse((self.directory / "proof.json").exists())

    def test_query_invariants_on_synthetic_in_memory_rows(self):
        self.assertEqual(self.run_cli()[0], 0)
        query = self.docker.verify_sql.replace("current_user=", "current_user()=")

        class BoolAnd:
            def __init__(self):
                self.value = True

            def step(self, value):
                self.value = self.value and bool(value)

            def finalize(self):
                return self.value

        with contextlib.closing(sqlite3.connect(":memory:")) as db:
            db.create_function("current_user", 0, lambda: "myfy")
            db.create_function("current_database", 0, lambda: DRILL)
            db.create_aggregate("bool_and", 1, BoolAnd)
            db.executescript('''ATTACH ':memory:' AS public; ATTACH ':memory:' AS pg_catalog;
                CREATE TABLE pg_catalog.pg_database (datname,oid);
                CREATE TABLE pg_catalog.pg_namespace (oid,nspname);
                INSERT INTO pg_catalog.pg_namespace VALUES (1,'public');
                CREATE TABLE pg_catalog.pg_class (oid,relnamespace,relkind,relname);
                CREATE TABLE pg_catalog.pg_attribute (attrelid,attname,attisdropped);
                CREATE TABLE public."user" (id,email,deleted_at);
                CREATE TABLE public.auth_identity (id,app_metadata,deleted_at);
                CREATE TABLE public.provider_identity (auth_identity_id,provider,entity_id,provider_metadata,deleted_at);
                CREATE TABLE public.product (deleted_at); CREATE TABLE public.sales_channel (deleted_at);
                INSERT INTO public."user" VALUES ('u','owner@example.invalid',NULL);
                INSERT INTO public.auth_identity VALUES ('a','{"user_id":"u"}',NULL);
                INSERT INTO public.auth_identity VALUES ('b','{"customer_id":"c"}',NULL);
                INSERT INTO public.provider_identity VALUES ('a','emailpass','owner@example.invalid','{"password":"synthetic"}',NULL);
                INSERT INTO public.provider_identity VALUES ('b','emailpass','other@example.invalid','{"password":"synthetic"}',NULL);
                INSERT INTO public.product VALUES (NULL); INSERT INTO public.sales_channel VALUES (NULL);''')
            db.execute("INSERT INTO pg_catalog.pg_database VALUES (?, 13899)", (DRILL,))
            for index, name in enumerate(sorted(TABLES), 1):
                db.execute("INSERT INTO pg_catalog.pg_class VALUES (?,1,'r',?)", (index, name))
                db.execute("INSERT INTO pg_catalog.pg_attribute VALUES (?,'id',0)", (index,))
            self.assertEqual(db.execute(query).fetchone(), (1, 1, 1))
            db.execute("UPDATE public.provider_identity SET entity_id=upper(entity_id) WHERE auth_identity_id='a'")
            self.assertEqual(db.execute(query).fetchone(), (1, 1, 0), "Medusa emailpass uses the exact entity_id")
            db.execute("UPDATE public.provider_identity SET entity_id=lower(entity_id)")
            db.execute("INSERT INTO public.auth_identity VALUES ('c','{\"user_id\":\"u\"}',NULL)")
            self.assertEqual(db.execute(query).fetchone(), (1, 1, 0))
            db.execute("UPDATE public.auth_identity SET deleted_at=1 WHERE id='c'")
            db.execute("UPDATE public.provider_identity SET provider_metadata='{}' WHERE auth_identity_id='a'")
            self.assertEqual(db.execute(query).fetchone(), (1, 1, 0))
            db.execute("DELETE FROM pg_catalog.pg_class WHERE relname='order'")
            self.assertEqual(db.execute(query).fetchone(), (1, 0, 0))

    def test_archive_changed_between_list_and_publish_has_no_proof(self):
        verify = backup.Cluster.verify

        def modify_after_verify(cluster, oid):
            verify(cluster, oid)
            with (self.directory / "myfy.dump.unverified").open("ab") as archive:
                archive.write(b"synthetic-modification")

        with patch.object(backup.Cluster, "verify", new=modify_after_verify):
            code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["reason"], "archive_changed")
        self.assertEqual(state["cleanup"], "removed")
        self.assertFalse((self.directory / "proof.json").exists())

    def test_different_oid_is_never_dropped(self):
        self.docker.replace_on_check = True
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["cleanup"], "manual_review_required")
        self.assertNotIn("drop", self.docker.calls)
        self.assertFalse((self.directory / "proof.json").exists())

    def test_drop_failure_blocks_publication(self):
        self.docker.failure = "drop"
        code, state = self.run_cli()
        self.assertNotEqual(code, 0)
        self.assertEqual(state["cleanup"], "manual_review_required")
        self.assertFalse((self.directory / "proof.json").exists())
        self.assertTrue((self.directory / "myfy.dump.unverified").exists())


if __name__ == "__main__":
    unittest.main()
