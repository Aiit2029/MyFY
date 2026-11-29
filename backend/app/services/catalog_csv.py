"""Explicit catalog formats and offline MyFY batching; no database/network I/O."""

import argparse
import csv
import hashlib
import io
import json
import re
from decimal import ROUND_HALF_UP, Context, Decimal, localcontext
from pathlib import Path

from app.services.shopify_csv import (
    MAX_BYTES,
    MAX_PRODUCTS,
    MAX_ROWS,
    SUPPORTED_HEADERS,
    _quote_error,
    parse_shopify_csv,
)

CATALOG_V1_HEADERS = (
    "id",
    "Handle",
    "Spu",
    "Title",
    "Sub Title",
    "Body（Html）",
    "Collection",
    "Meta Title",
    "Meta Keywords",
    "Meta Description",
    "Status",
    "Virtual Sales Count",
    "Variant Type",
    "Vendor",
    "Sale Count",
    "Inventory Police",
    "Inventory Police Type",
    "Remote Id",
    "Image Src",
    "Image Position",
    "Image Alt Text",
    "Variant Price",
    "Variant Compare At Price",
    "Variant Cost Price",
    "Variant SKU",
    "Variant Grams",
    "Variant Barcode",
    "Variant Qty",
    "Variant Image",
    "Option1 Name",
    "Option1 Value",
    "Option2 Name",
    "Option2 Value",
    "Option3 Name",
    "Option3 Value",
    "Variant Weight",
    "Variant Weight Unit",
    "Variant Note",
    "Tags",
)
CATALOG_V1_EXPLANATION = (
    "产品id",
    "产品Url Handle",
    "Spu",
    "产品标题",
    "产品副标题",
    "产品描述",
    "产品专辑，多个专辑用英文逗号隔开",
    "Meta Title",
    "Meta Keywords",
    "Meta Description",
    "产品状态，1代表上架，2代表下架",
    "产品虚拟销量",
    "产品类型，1为单规格，2为多规格",
    "产品供应商的名称",
    "产品实际销量",
    "是否跟踪库存，1为跟踪，2为不跟踪",
    "跟踪库存时有效：1为库存为0，允许购买，2为库存为0不允许购买，3库存为0自动下架",
    "远程id，一般作为同步数据使用",
    "产品图片Src Url",
    "产品图片排序位置",
    "图片Alt",
    "变体(规格)价格",
    "变体划线价格（原价）",
    "变体成本价格",
    "变体sku",
    "重量：克",
    "产品的条形码、UPC 或 ISBN 号。",
    "变体库存个数",
    "变体图片",
    "变体规格属性1-名称",
    "变体规格属性1-值",
    "变体规格属性2-名称",
    "变体规格属性2-值",
    "变体规格属性3-名称",
    "变体规格属性3-值",
    "变体重量",
    "重量单位（kg 或者 g），kg为千克，g为克",
    "变体备注",
    "商品角标",
)
RENAMES = {
    "Body（Html）": "Body (HTML)",
    "Meta Title": "SEO Title",
    "Meta Description": "SEO Description",
    "Variant Cost Price": "Cost per item",
    "Variant Qty": "Variant Inventory Qty",
}
SOURCE_MAX_BYTES = 4 * 1024 * 1024
SOURCE_MAX_ROWS = 10000
BRIDGE_HEADERS = sorted(SUPPORTED_HEADERS)
IMAGE_ONLY_FIELDS = {"id", "Handle", "Image Src", "Image Position"}


def _issue(row, field, message):
    return {"row": row, "field": field, "message": message}


def _remap_issue(issue, mapping):
    message = re.sub(
        r"first used on row ([0-9]+)",
        lambda match: f"first used on row {mapping.get(int(match[1]), int(match[1]))}",
        issue["message"],
    )
    return _issue(mapping.get(issue["row"], issue["row"]), issue["field"], message)


def _result(content):
    if not isinstance(content, bytes):
        raise TypeError("content must be bytes")
    return {"products": [], "errors": [], "warnings": [], "row_count": 0, "digest": hashlib.sha256(content).hexdigest()}


def _read_myfy(content, result, max_bytes, max_rows):
    if len(content) > max_bytes:
        result["errors"].append(_issue(0, "file", f"File exceeds {max_bytes} bytes."))
        return []
    try:
        text = content.decode("utf-8-sig", errors="strict")
    except UnicodeDecodeError:
        result["errors"].append(_issue(0, "encoding", "Expected strict UTF-8 with optional BOM."))
        return []
    quote_row = _quote_error(text)
    if quote_row is not None:
        result["errors"].append(_issue(quote_row, "csv", "Malformed CSV quoting."))
        return []
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    records = []
    try:
        if tuple(next(reader, ())) != CATALOG_V1_HEADERS:
            result["errors"].append(_issue(1, "headers", "catalog-v1 requires the exact ordered 39-column signature."))
            return []
        if tuple(next(reader, ())) != CATALOG_V1_EXPLANATION:
            result["errors"].append(
                _issue(2, "headers", "catalog-v1 requires the exact explanatory row; no heuristic skipping.")
            )
            return []
        result["warnings"].append(_issue(2, "headers", "Exact MyFY explanatory row skipped; not a product."))
        ids, handle_ids = {}, {}
        for cells in reader:
            if not cells:
                continue
            result["row_count"] += 1
            row = result["row_count"] + 2
            if result["row_count"] > max_rows:
                result["errors"].append(_issue(row, "file", f"Maximum {max_rows} data rows; prepare smaller batches."))
                break
            original = list(cells)
            if len(cells) == 40 and cells[-1] == "":
                populated = {CATALOG_V1_HEADERS[i] for i, value in enumerate(cells[:39]) if value.strip()}
                if populated <= IMAGE_ONLY_FIELDS and {"id", "Handle", "Image Src", "Image Position"} <= populated:
                    cells = cells[:-1]
                    result["warnings"].append(
                        _issue(row, "csv", "Known MyFY image-only extra trailing empty cell removed.")
                    )
            if len(cells) != 39:
                result["errors"].append(
                    _issue(row, "csv", "Unbalanced row; only the exact 40-cell image-row exception is accepted.")
                )
                continue
            data = dict(zip(CATALOG_V1_HEADERS, cells, strict=True))
            ident, handle = data["id"].strip(), data["Handle"].strip()
            if ident and not re.fullmatch(r"[0-9]{1,20}", ident):
                result["errors"].append(
                    _issue(row, "id", "Source id must be decimal digits (max20); never a target database id.")
                )
            if not handle:
                resolved = ids.get(ident) if ident else None
                if not resolved or data["Title"].strip():
                    result["errors"].append(
                        _issue(
                            row,
                            "Handle",
                            "Blank handle requires an explicit source id already mapped to one handle.",
                        )
                    )
                    continue
                handle = resolved
                data["Handle"] = handle
                original[1] = handle
                result["warnings"].append(
                    _issue(row, "Handle", "Blank continuation handle resolved from an explicit known source id.")
                )
            if ident:
                if ident in ids and ids[ident] != handle:
                    result["errors"].append(_issue(row, "id", "One source id maps to multiple handles."))
                if handle in handle_ids and handle_ids[handle] != ident:
                    result["errors"].append(_issue(row, "Handle", "One handle maps to multiple source ids."))
                ids[ident], handle_ids[handle] = handle, ident
            records.append((row, data, original))
    except csv.Error:
        result["errors"].append(_issue(result["row_count"] + 3, "csv", "Malformed CSV or oversized field."))
    return records


def _csv_bytes(headers, rows):
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8-sig")


def parse_catalog_csv(content: bytes, source_format: str) -> dict:
    """Common exact contract. No auto-detection or silent schema aliasing."""
    if source_format == "shopify":
        return parse_shopify_csv(content)
    result = _result(content)
    if source_format != "catalog-v1":
        result["errors"].append(_issue(0, "source_format", "Choose shopify or catalog-v1 explicitly."))
        return result
    records = _read_myfy(content, result, MAX_BYTES, MAX_ROWS)
    if result["errors"]:
        return result
    bridge, statuses, types, first_rows = [], {}, {}, {}
    for row, data, _ in records:
        handle = data["Handle"].strip()
        first_rows.setdefault(handle, row)
        converted = {}
        for field, value in data.items():
            target = RENAMES.get(field, field)
            if target in SUPPORTED_HEADERS and field not in {"Status", "Tags"}:
                converted[target] = value
            elif value.strip() and field not in {"Status", "Variant Type", "Variant Weight"}:
                result["warnings"].append(
                    _issue(row, field, "MyFY field is not represented in the common product model; not imported.")
                )
        status, variant_type = data["Status"].strip(), data["Variant Type"].strip()
        for value, field, registry in ((status, "Status", statuses), (variant_type, "Variant Type", types)):
            if value:
                if value not in {"1", "2"}:
                    result["errors"].append(_issue(row, field, "catalog-v1 expects source enum 1 or 2."))
                if handle in registry and registry[handle] != value:
                    result["errors"].append(_issue(row, field, "Conflicting product-level source enum."))
                registry[handle] = value
        if status:
            result["warnings"].append(
                _issue(row, "Status", "Source numeric status retained only as metadata; target remains draft0.")
            )
        is_variant = bool(data["Variant Price"].strip()) or any(
            data[k].strip()
            for k in (
                "Variant SKU",
                "Variant Qty",
                "Variant Grams",
                "Variant Weight",
                "Variant Weight Unit",
                "Option1 Value",
            )
        )
        if is_variant:
            for field in ("Variant Price", "Variant Qty", "Variant Grams", "Variant Weight", "Variant Weight Unit"):
                if not data[field].strip():
                    result["errors"].append(
                        _issue(row, field, "Explicit source value required; no inferred price, stock or weight.")
                    )
            grams, weight, unit = (data[k].strip() for k in ("Variant Grams", "Variant Weight", "Variant Weight Unit"))
            if not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", weight) or len(weight) > 11:
                result["errors"].append(
                    _issue(row, "Variant Weight", "Expected nonnegative Numeric(10,2), no exponent or rounding.")
                )
            elif grams.isascii() and grams.isdigit() and len(grams) <= 10 and unit in {"g", "kg", "oz", "lb"}:
                with localcontext(Context(prec=32, rounding=ROUND_HALF_UP)):
                    factor = {
                        "g": Decimal(1),
                        "kg": Decimal(1000),
                        "oz": Decimal("28.349523125"),
                        "lb": Decimal("453.59237"),
                    }[unit]
                    expected = (Decimal(grams) / factor).quantize(Decimal("0.01"))
                    if Decimal(weight) != expected:
                        result["errors"].append(
                            _issue(
                                row,
                                "Variant Weight",
                                "Weight conflicts with grams/unit at two-decimal precision; no correction made.",
                            )
                        )
        bridge.append([converted.get(field, "") for field in BRIDGE_HEADERS])
    parsed = parse_shopify_csv(_csv_bytes(BRIDGE_HEADERS, bridge))
    source_mapping = {i + 2: record[0] for i, record in enumerate(records)}
    for key in ("errors", "warnings"):
        for issue in parsed[key]:
            mapped = _remap_issue(issue, source_mapping)
            mapped["field"] = next((k for k, value in RENAMES.items() if value == issue["field"]), issue["field"])
            result[key].append(mapped)
    for product in parsed["products"]:
        product["source_status"] = statuses.get(product["handle"], "")
        if types.get(product["handle"]) == "1" and len(product["variants"]) != 1:
            result["errors"].append(
                _issue(
                    first_rows[product["handle"]],
                    "Variant Type",
                    "Single-variant source type contains multiple variants.",
                )
            )
    if not result["errors"]:
        result["products"] = parsed["products"]
    for key in ("errors", "warnings"):
        result[key].sort(key=lambda item: (item["row"], item["field"], item["message"]))
    return result


def prepare_catalog_batches(content: bytes) -> dict:
    """Pure offline splitter: bytes per batch plus original-row diagnostics.

    Structural ambiguity prevents splitting. Semantic errors do not alter data:
    review batches may be emitted, but can_import=False and errors remain global.
    """
    result = _result(content)
    records = _read_myfy(content, result, SOURCE_MAX_BYTES, SOURCE_MAX_ROWS)
    report = {
        "source_format": "catalog-v1",
        "digest": result["digest"],
        "row_count": result["row_count"],
        "product_count": 0,
        "batches": [],
        "errors": result["errors"],
        "warnings": result["warnings"],
        "can_import": False,
    }
    if result["errors"]:
        return report
    groups, skus = {}, {}
    for record in records:
        row, data, _ = record
        groups.setdefault(data["Handle"].strip(), []).append(record)
        sku = data["Variant SKU"].strip().casefold()
        if sku:
            if sku in skus:
                report["errors"].append(
                    _issue(
                        row,
                        "Variant SKU",
                        f"Duplicate SKU across source (first row {skus[sku]}); splitting does not resolve it.",
                    )
                )
            else:
                skus[sku] = row
    report["product_count"] = len(groups)
    batches, current, count = [], [], 0
    for group in groups.values():
        trial = current + group
        serialized = _csv_bytes(CATALOG_V1_HEADERS, [CATALOG_V1_EXPLANATION] + [r[2] for r in trial])
        if current and (count == MAX_PRODUCTS or len(trial) > MAX_ROWS or len(serialized) > MAX_BYTES):
            batches.append(current)
            current, count = [], 0
        current += group
        count += 1
        if (
            len(current) > MAX_ROWS
            or len(_csv_bytes(CATALOG_V1_HEADERS, [CATALOG_V1_EXPLANATION] + [r[2] for r in current])) > MAX_BYTES
        ):
            report["errors"].append(
                _issue(group[0][0], "file", "One product cannot fit upload bounds; product group cannot be split.")
            )
            return report
    if current:
        batches.append(current)
    for index, batch in enumerate(batches, 1):
        payload = _csv_bytes(CATALOG_V1_HEADERS, [CATALOG_V1_EXPLANATION] + [r[2] for r in batch])
        parsed = parse_catalog_csv(payload, "catalog-v1")
        source_rows = [r[0] for r in batch]
        diagnostics = {}
        for key in ("errors", "warnings"):
            mapping = {i + 3: source_row for i, source_row in enumerate(source_rows)}
            diagnostics[key] = [_remap_issue(item, mapping) for item in parsed[key]]
            report[key].extend(diagnostics[key])
        report["batches"].append(
            {
                "index": index,
                "content": payload,
                "digest": parsed["digest"],
                "bytes": len(payload),
                "row_count": len(batch),
                "product_count": len({r[1]["Handle"].strip() for r in batch}),
                "source_rows": source_rows,
                "errors": diagnostics["errors"],
                "warning_count": len(diagnostics["warnings"]),
            }
        )
    for key in ("errors", "warnings"):
        report[key] = sorted(
            {(i["row"], i["field"], i["message"]): i for i in report[key]}.values(),
            key=lambda item: (item["row"], item["field"], item["message"]),
        )
    report["can_import"] = not report["errors"] and bool(report["batches"])
    for batch in report["batches"]:
        batch["can_import"] = report["can_import"]
        batch["review_only"] = not report["can_import"]
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Offline MyFY CSV review batches; never imports into a database.")
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", required=True, type=Path, help="New directory; must not exist")
    args = parser.parse_args(argv)
    with args.source.open("rb") as source:
        content = source.read(SOURCE_MAX_BYTES + 1)
    if len(content) > SOURCE_MAX_BYTES:
        parser.error("Source exceeds 4MiB; source was not fully read and no output was written")
    report = prepare_catalog_batches(content)
    args.output.mkdir(parents=True, exist_ok=False)
    for batch in report["batches"]:
        name = f"catalog-review-batch-{batch['index']:03d}.csv"
        with (args.output / name).open("xb") as target:
            target.write(batch.pop("content"))
        batch["file"] = name
    with (args.output / "manifest.json").open("x", encoding="utf-8") as target:
        json.dump(report, target, ensure_ascii=False, indent=2)
    print(
        json.dumps(
            {
                "directory": str(args.output),
                "batches": len(report["batches"]),
                "products": report["product_count"],
                "rows": report["row_count"],
                "errors": len(report["errors"]),
                "warnings": len(report["warnings"]),
                "can_import": report["can_import"],
            },
            ensure_ascii=True,
        )
    )
    return 0 if report["can_import"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
