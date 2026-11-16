"""Create-only import provenance, with database uniqueness for safe retries."""

from datetime import UTC, datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class ProductImportBatch(Base):
    __tablename__ = "product_import_batch"
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), primary_key=True)
    source_store: Mapped[str] = mapped_column(String(64), primary_key=True)
    file_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    confirmation_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    account_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    result_json: Mapped[str] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=lambda: datetime.now(UTC).replace(tzinfo=None)
    )


class ProductImportSource(Base):
    __tablename__ = "product_import_source"
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), primary_key=True)
    source_store: Mapped[str] = mapped_column(String(64), primary_key=True)
    handle_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    source_handle: Mapped[str] = mapped_column(String(255), nullable=False)
    product_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("product.id"), nullable=False)
    file_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    manifest_json: Mapped[str] = mapped_column(Text().with_variant(LONGTEXT(), "mysql"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=lambda: datetime.now(UTC).replace(tzinfo=None)
    )
