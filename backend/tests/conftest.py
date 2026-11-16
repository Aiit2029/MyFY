"""Never use .env's application database: isolate BEFORE importing any app module."""
import os
import tempfile
from pathlib import Path

import pytest
from sqlalchemy import BigInteger, event
from sqlalchemy.ext.compiler import compiles

_TEST_ROOT = tempfile.TemporaryDirectory(prefix="fecify-pytest-")
_TEST_URL = "sqlite:///" + (Path(_TEST_ROOT.name) / "test.sqlite").as_posix()
os.environ["DATABASE_URL"] = _TEST_URL
os.environ["UPLOAD_DIR"] = str(Path(_TEST_ROOT.name) / "uploads")
os.environ["DEBUG"] = "false"
os.environ["PAYMENT_WEBHOOK_SECRET"] = "isolated-test-webhook-secret"

if os.environ.get("FECIFY_TEST_MYSQL") == "1":
    from uuid import uuid4

    from sqlalchemy import create_engine
    from sqlalchemy.engine import URL

    from app.core.config import settings

    # Connect without selecting any existing database; only CREATE a fresh UUID name.
    name = "fecify_test_" + uuid4().hex
    server_url = URL.create("mysql+pymysql", username=settings.db_user,
                            password=settings.db_password, host=settings.db_host,
                            port=settings.db_port, query={"charset": "utf8mb4"})
    admin = create_engine(server_url)
    with admin.connect() as connection:
        connection.exec_driver_sql(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4")
    admin.dispose()
    _TEST_URL = server_url.set(database=name).render_as_string(hide_password=False)
    os.environ["DATABASE_URL"] = _TEST_URL
    settings.database_url = _TEST_URL
    print(f"Created isolated MySQL database: {name} (retained; never DROP)")


@compiles(BigInteger, "sqlite")
def _sqlite_bigint(type_, compiler, **kw):
    return "INTEGER"


@pytest.fixture(scope="session", autouse=True)
def isolated_database():
    from app.db.init_db import main
    from app.db.session import engine

    if engine.dialect.name == "mysql":
        assert engine.url.database == name and name.startswith("fecify_test_")
    else:
        assert engine.url.drivername == "sqlite"
        assert Path(engine.url.database).resolve() == (Path(_TEST_ROOT.name) / "test.sqlite").resolve()

        @event.listens_for(engine, "connect")
        def foreign_keys(connection, record):
            connection.execute("PRAGMA foreign_keys=ON")

    main()
    # Explicit shop grants; production roles are never changed by this fixture.
    from app.db.session import SessionLocal
    from app.models import ManagerRole

    with SessionLocal() as db:
        db.get(ManagerRole, 1).permissions = '{"shop_ids": [1]}'
        db.commit()
    yield
    engine.dispose()
    _TEST_ROOT.cleanup()
