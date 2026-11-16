"""Transactional database sequences. No count/MAX or process-local counters."""
from sqlalchemy import BigInteger, String, select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db.session import Base


class DocumentSequence(Base):
    __tablename__ = "document_sequence"
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    value: Mapped[int] = mapped_column(BigInteger, nullable=False)


def next_number(db: Session, kind: str) -> str:
    dialect = db.get_bind().dialect.name
    if dialect == "mysql":
        stmt = mysql_insert(DocumentSequence).values(kind=kind, value=1)
        stmt = stmt.on_duplicate_key_update(value=DocumentSequence.value + 1)
    elif dialect == "sqlite":
        stmt = sqlite_insert(DocumentSequence).values(kind=kind, value=1)
        stmt = stmt.on_conflict_do_update(
            index_elements=[DocumentSequence.kind], set_={"value": DocumentSequence.value + 1}
        )
    else:
        raise RuntimeError("Document sequences require MySQL or SQLite")
    db.execute(stmt)
    value = db.scalar(select(DocumentSequence.value).where(DocumentSequence.kind == kind).with_for_update())
    # A reserved namespace avoids collisions with legacy timestamp/count identifiers.
    return f"V2-{kind}-{value:020d}"
