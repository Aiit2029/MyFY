"""Synthetic MyFY fixtures only; no business database or real export copies."""

import csv
import hashlib
import io
import json

import pytest

from app.services.catalog_csv import (
    CATALOG_V1_EXPLANATION,
    CATALOG_V1_HEADERS,
    MAX_BYTES,
    SOURCE_MAX_BYTES,
    _csv_bytes,
    main,
    parse_catalog_csv,
    prepare_catalog_batches,
)
from app.services.shopify_csv import parse_shopify_csv


@pytest.fixture(scope="module", autouse=True)
def isolated_database():
    yield


def row(**changes):
    base = {
        "id": "10",
        "Handle": "shirt",
        "Title": "Shirt",
        "Status": "1",
        "Variant Type": "1",
        "Variant Price": "12.34",
        "Variant Compare At Price": "20.00",
        "Variant Cost Price": "3.00",
        "Variant Qty": "5",
        "Variant Grams": "250",
        "Variant Weight": "0.25",
        "Variant Weight Unit": "kg",
    }
    base.update(changes)
    return [base.get(field, "") for field in CATALOG_V1_HEADERS]


def export(*rows, labels=CATALOG_V1_EXPLANATION, headers=CATALOG_V1_HEADERS):
    return _csv_bytes(headers, [labels, *rows])


def issues(result, field):
    return [i for i in result["errors"] if i["field"] == field]


def test_explicit_formats_and_unchanged_shopify_dispatch():
    content = b"Handle,Title,Variant Price\na,A,1\n"
    assert parse_catalog_csv(content, "shopify") == parse_shopify_csv(content)
    assert issues(parse_catalog_csv(content, "auto"), "source_format")
    assert issues(parse_catalog_csv(content, "catalog-v1"), "headers")


def test_catalog_v1_contract_preserves_source_status_without_publishing():
    content = export(
        row(**{"Body（Html）": '<p onclick="bad()">Hello</p>', "Meta Title": "SEO", "Meta Description": "Desc"})
    )
    result = parse_catalog_csv(content, "catalog-v1")
    assert set(result) == {"products", "errors", "warnings", "row_count", "digest"}
    assert result["errors"] == []
    assert result["digest"] == hashlib.sha256(content).hexdigest()
    assert result["row_count"] == 1
    product = result["products"][0]
    assert product["source_status"] == "1" and "status" not in product
    assert product["body_html"] == "<p>Hello</p>"
    assert product["meta_title"] == "SEO" and product["meta_description"] == "Desc"
    assert product["variants"][0]["cost_price"] == "3.00"
    assert product["variants"][0]["qty"] == 5
    assert product["variants"][0]["weight"] == "0.25"
    assert {i["field"] for i in result["warnings"]} >= {"headers", "id", "Status", "Body（Html）"}
    assert result == parse_catalog_csv(content, "catalog-v1")


@pytest.mark.parametrize("change", ["header", "label", "missing-label", "extra-column"])
def test_exact_signatures_no_heuristic_explanation_skipping(change):
    headers, labels = list(CATALOG_V1_HEADERS), list(CATALOG_V1_EXPLANATION)
    if change == "header":
        headers[5] = "Body (HTML)"
    if change == "label":
        labels[0] = "not product id"
    if change == "extra-column":
        headers.append("Extension")
    if change == "missing-label":
        labels = row()
    assert issues(parse_catalog_csv(export(row(), headers=headers, labels=labels), "catalog-v1"), "headers")


def image_row(**changes):
    data = {"id": "10", "Handle": "shirt", "Image Src": "https://cdn.shopify.com/demo.jpg", "Image Position": "1"}
    data.update(changes)
    return [data.get(field, "") for field in CATALOG_V1_HEADERS]


def test_exact_extra_empty_cell_image_row_only():
    result = parse_catalog_csv(export(row(), image_row() + [""]), "catalog-v1")
    assert not result["errors"]
    assert len(result["products"][0]["variants"]) == 1
    assert len(result["products"][0]["images"]) == 1
    assert any(i["field"] == "csv" and i["row"] == 4 for i in result["warnings"])
    for bad in (
        row() + [""],
        image_row() + ["nonempty"],
        image_row(**{"Image Alt Text": "not proven"}) + [""],
        image_row()[:-1],
        image_row() + ["", ""],
    ):
        assert issues(parse_catalog_csv(export(row(), bad), "catalog-v1"), "csv")


def test_blank_handle_only_resolves_unambiguously():
    for continuation in (image_row(Handle=""),):
        result = parse_catalog_csv(export(row(), continuation), "catalog-v1")
        assert result["errors"] == []
        assert len(result["products"]) == 1
        assert any(w["field"] == "Handle" for w in result["warnings"])
    for bad in (image_row(id="99", Handle=""), image_row(id="", Handle=""), row(Handle="")):
        assert issues(parse_catalog_csv(export(row(), bad), "catalog-v1"), "Handle")
    assert issues(parse_catalog_csv(export(image_row(id="", Handle="")), "catalog-v1"), "Handle")


def test_ids_do_not_allow_cross_product_misassociation():
    assert issues(parse_catalog_csv(export(row(), row(Handle="hat")), "catalog-v1"), "id")
    assert issues(parse_catalog_csv(export(row(), image_row(id="99")), "catalog-v1"), "Handle")
    assert issues(parse_catalog_csv(export(row(id="not-id")), "catalog-v1"), "id")


@pytest.mark.parametrize(
    "field,value",
    [
        ("Variant Qty", "-1"),
        ("Variant Qty", "-3"),
        ("Variant Qty", ""),
        ("Variant Grams", ""),
        ("Variant Weight", ""),
        ("Variant Weight Unit", ""),
        ("Variant Price", ""),
        ("Variant Weight", "0.26"),
        ("Variant Weight", "0.251"),
        ("Status", "active"),
        ("Variant Type", "3"),
    ],
)
def test_required_values_negative_stock_and_weight_conflicts_fail_closed(field, value):
    result = parse_catalog_csv(export(row(**{field: value})), "catalog-v1")
    assert issues(result, field)
    assert result["products"] == []


def test_oz_weight_consistency_checks_rounded_display_not_guessed_grams():
    result = parse_catalog_csv(
        export(row(**{"Variant Grams": "870", "Variant Weight": "30.69", "Variant Weight Unit": "oz"})), "catalog-v1"
    )
    assert result["errors"] == []
    assert result["products"][0]["variants"][0]["gram"] == 870


def test_noncontiguous_variants_and_original_row_diagnostics():
    first = row(**{"Variant Type": "2", "Option1 Name": "Size", "Option1 Value": "S"})
    other = row(id="11", Handle="hat", Title="Hat")
    second = row(Title="", **{"Variant Type": "2", "Option1 Name": "Size", "Option1 Value": "M", "Variant Qty": "-1"})
    result = parse_catalog_csv(export(first, other, second), "catalog-v1")
    assert issues(result, "Variant Qty")[0]["row"] == 5
    assert result["row_count"] == 3


def test_unrepresentable_fields_warn_instead_of_false_parity():
    fields = [
        "Spu",
        "Sub Title",
        "Collection",
        "Meta Keywords",
        "Virtual Sales Count",
        "Sale Count",
        "Inventory Police",
        "Inventory Police Type",
        "Remote Id",
        "Variant Note",
        "Tags",
    ]
    result = parse_catalog_csv(export(row(**dict.fromkeys(fields, "value"))), "catalog-v1")
    assert not result["errors"]
    assert set(fields) <= {w["field"] for w in result["warnings"]}
    assert result["products"][0]["tags"] == []  # MyFY Tags means badge, not Shopify tags.


def test_conflicting_status_single_variant_type_and_skus_rejected():
    result = parse_catalog_csv(export(row(), image_row(Status="2")), "catalog-v1")
    assert issues(result, "Status")
    first = row(**{"Option1 Name": "Size", "Option1 Value": "S"})
    second = row(Title="", **{"Option1 Name": "Size", "Option1 Value": "M"})
    assert issues(parse_catalog_csv(export(first, second), "catalog-v1"), "Variant Type")
    first = row(**{"Variant SKU": "same"})
    second = row(id="11", Handle="hat", Title="Hat", **{"Variant SKU": "SAME"})
    assert issues(parse_catalog_csv(export(first, second), "catalog-v1"), "Variant SKU")


def test_upload_limits_unchanged():
    rows = [row(id=str(i), Handle=f"item-{i}") for i in range(201)]
    assert issues(parse_catalog_csv(export(*rows), "catalog-v1"), "Handle")
    assert issues(parse_catalog_csv(b"x" * (MAX_BYTES + 1), "catalog-v1"), "file")


def test_splitter_preserves_groups_counts_raw_digest_and_lineage():
    rows = [row(id=str(i), Handle=f"item-{i}") for i in range(201)]
    rows.insert(100, image_row(id="0", Handle="item-0") + [""])
    content = export(*rows)
    result = prepare_catalog_batches(content)
    assert result["can_import"] and not result["errors"]
    assert result["product_count"] == 201 and result["row_count"] == 202
    assert result["digest"] == hashlib.sha256(content).hexdigest()
    assert [b["product_count"] for b in result["batches"]] == [200, 1]
    assert result["batches"][0]["source_rows"][:2] == [3, 103]
    all_rows = []
    for batch in result["batches"]:
        assert batch["bytes"] <= MAX_BYTES and batch["row_count"] <= 2000
        assert batch["digest"] == hashlib.sha256(batch["content"]).hexdigest()
        assert parse_catalog_csv(batch["content"], "catalog-v1")["errors"] == []
        all_rows.extend(batch["source_rows"])
    assert sorted(all_rows) == list(range(3, 205))


def test_splitter_does_not_hide_cross_batch_duplicate_skus():
    rows = [row(id=str(i), Handle=f"item-{i}") for i in range(201)]
    rows[0][24] = "SAME"
    rows[-1][24] = "same"
    result = prepare_catalog_batches(export(*rows))
    assert len(result["batches"]) == 2
    assert not result["can_import"]
    assert issues(result, "Variant SKU")[0]["row"] == 203
    assert all(not b["errors"] for b in result["batches"])


def test_splitter_semantic_errors_remain_in_original_rows():
    rows = [row(id=str(i), Handle=f"item-{i}") for i in range(201)]
    rows[-1][27] = "-3"
    result = prepare_catalog_batches(export(*rows))
    assert not result["can_import"] and len(result["batches"]) == 2
    assert issues(result, "Variant Qty")[0]["row"] == 203


def test_splitter_refuses_ambiguous_structure_and_source_size():
    result = prepare_catalog_batches(export(row(), row() + ["extra"]))
    assert not result["batches"] and issues(result, "csv")
    assert issues(prepare_catalog_batches(b"x" * (SOURCE_MAX_BYTES + 1)), "file")


def test_offline_cli_writes_review_artifacts_without_overwrite(tmp_path):
    source = tmp_path / "synthetic.csv"
    source.write_bytes(export(row()))
    output = tmp_path / "review"
    assert main([str(source), "--output", str(output)]) == 0
    manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["can_import"] and "content" not in manifest["batches"][0]
    assert source.read_bytes() == export(row())
    with pytest.raises(FileExistsError):
        main([str(source), "--output", str(output)])
    reader = csv.reader(io.StringIO((output / manifest["batches"][0]["file"]).read_text(encoding="utf-8-sig")))
    assert tuple(next(reader)) == CATALOG_V1_HEADERS
