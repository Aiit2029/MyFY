"""Immutable attestations and append-only catalog-publication events."""

from datetime import UTC, datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, Text, event
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def utcnow():
    return datetime.now(UTC).replace(tzinfo=None)


class PublicationEpoch(Base):
    """Monotonic shop generation; supported catalog/config writers increment it."""

    __tablename__ = "product_publication_epoch"
    __table_args__ = {"mysql_engine": "InnoDB"}
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), primary_key=True)
    value: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)


class PublicationReview(Base):
    __tablename__ = "product_publication_review"
    __table_args__ = {"mysql_engine": "InnoDB"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), nullable=False)
    product_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("product.id"), nullable=False)
    reviewer_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("manager_account.id"), nullable=False)
    rules_version: Mapped[str] = mapped_column(String(32), nullable=False)
    snapshot_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    evidence_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    snapshot_json: Mapped[str] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"), nullable=False)
    evidence_json: Mapped[str] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class PublicationEvent(Base):
    __tablename__ = "product_publication_event"
    __table_args__ = {"mysql_engine": "InnoDB"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    review_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("product_publication_review.id"), unique=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), nullable=False)
    product_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("product.id"), nullable=False)
    actor_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("manager_account.id"), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    snapshot_json: Mapped[str] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)


@event.listens_for(PublicationReview, "before_update")
@event.listens_for(PublicationReview, "before_delete")
@event.listens_for(PublicationEvent, "before_update")
@event.listens_for(PublicationEvent, "before_delete")
def immutable_publication_record(mapper, connection, target):
    raise ValueError("Publication audit records are immutable")
