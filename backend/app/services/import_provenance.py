"""Lossless cell-level provenance for already validated CSV imports; inert data only.

The source file digest binds original bytes. Snapshots preserve cell values and
logical row numbers, not CSV quoting/BOM bytes. Never render raw HTML as markup.
"""

import csv
import hashlib
import io
import re

from app.services.shopify_csv import MAX_BYTES, MAX_COLUMNS, MAX_PRODUCTS, MAX_ROWS, _quote_error

_HANDLE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z", re.ASCII)


def capture_source_snapshots(content: bytes, source_format: str) -> dict:
    """Retain source-only fields for later semantic mapping without activating them."""
    if not isinstance(content, bytes) or len(content) > MAX_BYTES:
        raise ValueError("Invalid provenance source size")
    if source_format not in ("shopify", "catalog-v1"):
        raise ValueError("Unsupported provenance format")
    text = content.decode("utf-8-sig", errors="strict")
    if _quote_error(text) is not None:
        raise ValueError("Invalid provenance CSV quoting")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    headers = next(reader, [])
    if not headers or len(headers) > MAX_COLUMNS or len(set(headers)) != len(headers) or "Handle" not in headers:
        raise ValueError("Invalid provenance headers")
    explanation = None
    first_row = 2
    if source_format == "catalog-v1":
        from app.services.catalog_csv import CATALOG_V1_EXPLANATION, CATALOG_V1_HEADERS

        if tuple(headers) != CATALOG_V1_HEADERS:
            raise ValueError("Invalid provenance MyFY headers")
        explanation = next(reader, [])
        if tuple(explanation) != CATALOG_V1_EXPLANATION:
            raise ValueError("Invalid provenance explanation row")
        first_row = 3
    handle_column = headers.index("Handle")
    digest = hashlib.sha256(content).hexdigest()
    groups, known_ids = {}, {}
    count = 0
    try:
        for cells in reader:
            if not cells:
                continue
            count += 1
            if count > MAX_ROWS:
                raise ValueError("Too many provenance rows")
            row = first_row + count - 1
            check_cells = cells
            if source_format == "catalog-v1" and len(cells) == 40 and cells[-1] == "":
                populated = {headers[i] for i, v in enumerate(cells[:39]) if v.strip()}
                if populated == {"id", "Handle", "Image Src", "Image Position"}:
                    check_cells = cells[:-1]
            if len(check_cells) != len(headers):
                raise ValueError("Invalid provenance row width")
            handle = check_cells[handle_column].strip()
            if source_format == "catalog-v1":
                ident = check_cells[0].strip()
                if not handle:
                    handle = known_ids.get(ident, "") if ident else ""
                if ident:
                    if ident in known_ids and known_ids[ident] != handle:
                        raise ValueError("Ambiguous provenance identity")
                    known_ids[ident] = handle
            if not isinstance(handle, str) or len(handle) > 255 or not _HANDLE.fullmatch(handle):
                raise ValueError("Invalid provenance identity")
            if handle not in groups:
                if len(groups) >= MAX_PRODUCTS:
                    raise ValueError("Too many provenance products")
                groups[handle] = {
                    "source_format": source_format,
                    "file_digest": digest,
                    "headers": list(headers),
                    "rows": [],
                }
                if explanation is not None:
                    groups[handle]["explanation_row"] = list(explanation)
            groups[handle]["rows"].append({"row": row, "cells": list(cells)})
    except csv.Error:
        raise ValueError("Invalid provenance CSV") from None
    return groups
