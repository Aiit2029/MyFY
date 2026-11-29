"""Synthetic, offline policy fixtures; no application database is initialized."""

import builtins
import csv
import importlib
import io
import json
import socket
from copy import deepcopy

import pytest

from app.services import import_policy
from app.services.catalog_csv import CATALOG_V1_EXPLANATION, CATALOG_V1_HEADERS, parse_catalog_csv
from app.services.import_policy import POLICY_VERSION, evaluate_import_policy
from app.services.shopify_csv import parse_shopify_csv


@pytest.fixture(scope="module", autouse=True)
def isolated_database():
    """Override the integration suite's database-initializing fixture."""
    yield


def parsed_fixture(**changes):
    product = {
        "handle": "synthetic-shirt",
        "title": "Synthetic Shirt",
        "body_html": "<p>Body</p>",
        "vendor": "",
        "tags": [],
        "meta_title": "",
        "meta_description": "",
        "source_status": "",
        "options": [{"name": "Size", "values": ["S"], "position": 1}],
        "images": [],
        "variants": [
            {
                "title": "S",
                "price": "12.30",
                "compare_at_price": "15.00",
                "cost_price": "3.50",
                "sku": "TEST-01",
                "barcode": "001234",
                "qty": 0,
                "gram": 100,
                "weight": "100.00",
                "weight_unit": "g",
                "option1": "S",
                "option2": "",
                "option3": "",
                "position": 1,
            }
        ],
    }
    result = {"products": [product], "errors": [], "warnings": [], "row_count": 1, "digest": "private-digest"}
    result.update(changes)
    return result


def categories(items):
    return {item["category"]: item["count"] for item in items}


def diagnostic(field, message="Synthetic source diagnostic", row=2):
    return {"row": row, "field": field, "message": message}


def shopify_parsed(extra=None):
    row = {"Handle": "synthetic-shirt", "Title": "Synthetic Shirt", "Variant Price": "12.30"}
    row.update(extra or {})
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=list(row))
    writer.writeheader()
    writer.writerow(row)
    return parse_shopify_csv(output.getvalue().encode())


def test_exact_stable_contract():
    result = evaluate_import_policy(parsed_fixture())
    assert set(result) == {
        "version",
        "policy_decisions",
        "review_required",
        "publication_blocked",
        "hard_blocks",
        "staged_warnings",
        "accepted_fields",
        "review_fields",
    }
    assert result["version"] == POLICY_VERSION == 1
    assert result["hard_blocks"] == []
    assert result["review_required"] is True
    assert result["publication_blocked"] is True
    assert result["staged_warnings"] == [{"category": "source_currency_unverifiable", "count": 1}]
    assert result["policy_decisions"] == sorted(
        result["policy_decisions"], key=lambda item: (item["category"], item["decision"])
    )


def test_normalized_core_fields_are_auto_accepted():
    result = evaluate_import_policy(parsed_fixture())
    assert set(result["accepted_fields"]) == {
        "title",
        "body_html",
        "options",
        "price",
        "compare_at_price",
        "cost_price",
        "sku",
        "barcode",
        "gram",
        "weight",
        "weight_unit",
        "variant_dimensions",
    }
    assert all(count == 1 for count in result["accepted_fields"].values())
    assert all(
        item["decision"] == "auto_accept"
        for item in result["policy_decisions"]
        if item["category"] in result["accepted_fields"]
    )


def test_source_currency_unverified_does_not_block_draft_creation():
    result = evaluate_import_policy(parsed_fixture(), target_currency_mismatch=False)
    assert not result["hard_blocks"]
    assert result["review_fields"]["source_currency_unverifiable"] == 1
    assert result["publication_blocked"]


def test_catalog_v1_currency_is_also_unverifiable():
    result = evaluate_import_policy(parsed_fixture(), source_format="catalog-v1")
    assert not result["hard_blocks"]
    assert result["review_fields"] == {"source_currency_unverifiable": 1}


def test_currency_claim_in_payload_never_bypasses_review():
    parsed = parsed_fixture()
    parsed["currency"] = "USD"
    parsed["source_currency_verified"] = True
    result = evaluate_import_policy(parsed)
    assert result["review_fields"]["source_currency_unverifiable"] == 1
    assert result["publication_blocked"]


def test_target_currency_mismatch_is_hard_block_without_conversion():
    parsed = parsed_fixture()
    before = deepcopy(parsed)
    result = evaluate_import_policy(parsed, target_currency_mismatch=True)
    assert categories(result["hard_blocks"])["target_currency_mismatch"] == 1
    assert result["accepted_fields"] == {}
    assert parsed == before


@pytest.mark.parametrize("source_format", ["auto", "Shopify", "shopify-v2", "", None, ["shopify"]])
def test_unsupported_formats_fail_closed(source_format):
    result = evaluate_import_policy(parsed_fixture(), source_format=source_format)
    assert categories(result["hard_blocks"])["unsupported_format"] == 1
    assert result["publication_blocked"]
    assert result["accepted_fields"] == {}


def test_parser_errors_invalidate_partial_parsed_products():
    result = evaluate_import_policy(parsed_fixture(errors=[diagnostic("Title"), diagnostic("Variant Price")]))
    assert categories(result["hard_blocks"])["parser_errors"] == 2
    assert result["accepted_fields"] == {}


def test_external_target_conflicts_are_counted_not_reflected():
    conflicts = [{"handle": "secret-handle", "reason": "sensitive reason"}, {"skus": ["secret-sku"]}]
    result = evaluate_import_policy(parsed_fixture(), conflicts=conflicts)
    assert categories(result["hard_blocks"])["conflicts"] == 2
    assert "secret" not in json.dumps(result)
    assert "sensitive reason" not in json.dumps(result)


def test_duplicate_product_handles_are_hard_blocked():
    parsed = parsed_fixture()
    parsed["products"].append(deepcopy(parsed["products"][0]))
    result = evaluate_import_policy(parsed)
    assert categories(result["hard_blocks"])["duplicate_identity"] == 2  # handle and SKU


def test_duplicate_skus_casefold_across_products_are_hard_blocked():
    parsed = parsed_fixture()
    second = deepcopy(parsed["products"][0])
    second["handle"] = "another-shirt"
    second["variants"][0]["sku"] = "test-01"
    parsed["products"].append(second)
    assert categories(evaluate_import_policy(parsed)["hard_blocks"])["duplicate_identity"] == 1


def test_blank_skus_are_not_inferred_as_duplicate_identity():
    parsed = parsed_fixture()
    product = parsed["products"][0]
    product["variants"][0]["sku"] = ""
    second = deepcopy(product)
    second["handle"] = "another-shirt"
    parsed["products"].append(second)
    assert evaluate_import_policy(parsed)["hard_blocks"] == []


def test_barcode_portability_does_not_infer_universal_uniqueness():
    parsed = parsed_fixture()
    second = deepcopy(parsed["products"][0])
    second["handle"] = "another-shirt"
    second["variants"][0]["sku"] = "OTHER-SKU"
    parsed["products"].append(second)
    result = evaluate_import_policy(parsed)
    assert result["hard_blocks"] == []
    assert result["accepted_fields"]["barcode"] == 2


@pytest.mark.parametrize("handle", ["", "bad space", "UPPER", "-bad", "a" * 256, None, 17])
def test_invalid_handle_is_hard_blocked(handle):
    parsed = parsed_fixture()
    parsed["products"][0]["handle"] = handle
    assert "invalid_identity" in categories(evaluate_import_policy(parsed)["hard_blocks"])


def test_duplicate_variant_dimensions_casefold_are_hard_blocked():
    parsed = parsed_fixture()
    product = parsed["products"][0]
    product["options"][0]["values"].append("s")
    variant = dict(product["variants"][0], sku="TEST-02", option1="s", position=2)
    product["variants"].append(variant)
    assert "duplicate_identity" in categories(evaluate_import_policy(parsed)["hard_blocks"])


def test_variant_dimension_requires_declared_option():
    parsed = parsed_fixture()
    parsed["products"][0]["options"] = []
    assert "invalid_identity" in categories(evaluate_import_policy(parsed)["hard_blocks"])


def test_variant_dimension_must_belong_to_declared_values():
    parsed = parsed_fixture()
    parsed["products"][0]["variants"][0]["option1"] = "undeclared-value"
    assert "invalid_identity" in categories(evaluate_import_policy(parsed)["hard_blocks"])


def test_duplicate_variant_position_is_hard_blocked():
    parsed = parsed_fixture()
    product = parsed["products"][0]
    product["options"][0]["values"].append("M")
    product["variants"].append(dict(product["variants"][0], sku="TEST-02", option1="M"))
    result = evaluate_import_policy(parsed)
    assert "duplicate_identity" in categories(result["hard_blocks"])


@pytest.mark.parametrize("field", ["sku", "barcode", "option1"])
def test_invalid_identity_control_text_fails_closed(field):
    parsed = parsed_fixture()
    parsed["products"][0]["variants"][0][field] = "secret\x00value"
    result = evaluate_import_policy(parsed)
    assert "invalid_identity" in categories(result["hard_blocks"])
    assert "secret" not in json.dumps(result)


@pytest.mark.parametrize(
    "field,category",
    [
        ("Variant Inventory Qty", "inventory_semantics"),
        ("Variant Qty", "inventory_semantics"),
        ("Inventory Police", "inventory_semantics"),
        ("Location", "inventory_semantics"),
        ("Variant Fulfillment Service", "fulfillment_semantics"),
        ("Variant Requires Shipping", "shipping_semantics"),
        ("Variant Taxable", "tax_semantics"),
        ("Tax Code", "tax_semantics"),
        ("Included / United States", "market_semantics"),
        ("Price / International", "market_semantics"),
        ("Market", "market_semantics"),
        ("Translation", "translation_semantics"),
        ("Locale", "translation_semantics"),
        ("Product Metafield: custom.private", "plugin_semantics"),
        ("Plugin State", "plugin_semantics"),
        ("Google Shopping / Custom Product", "plugin_semantics"),
        ("Collection", "collection_semantics"),
        ("Product Category", "collection_semantics"),
        ("Published", "source_publication"),
        ("Status", "source_publication"),
        ("Image Src", "external_images"),
        ("Variant Image", "external_images"),
    ],
)
def test_semantic_warning_categories_require_review_but_allow_drafts(field, category):
    result = evaluate_import_policy(parsed_fixture(warnings=[diagnostic(field)]))
    assert not result["hard_blocks"]
    assert result["review_fields"][category] == 1
    assert result["review_required"]
    assert {"category": category, "count": 1, "decision": "staged_review"} in result["policy_decisions"]


def test_unrecognized_warning_label_is_redacted_and_requires_review():
    result = evaluate_import_policy(
        parsed_fixture(warnings=[diagnostic("PRIVATE unknown https://private.invalid/path")])
    )
    assert result["review_fields"]["unsupported_fields"] == 1
    assert "PRIVATE" not in json.dumps(result)
    assert "https://" not in json.dumps(result)


def test_source_metadata_is_reviewed_even_if_warning_missing():
    parsed = parsed_fixture()
    product = parsed["products"][0]
    product["source_status"] = "active"
    product["images"] = [{"src": "https://private.invalid/a.png"}]
    product["variants"][0]["qty"] = 12
    result = evaluate_import_policy(parsed)
    for category in ("source_publication", "external_images", "inventory_semantics"):
        assert result["review_fields"][category] == 1
    assert "qty" not in result["accepted_fields"]
    assert not result["hard_blocks"]


def test_warning_and_normalized_metadata_are_not_double_counted():
    parsed = parsed_fixture(
        warnings=[diagnostic("Status"), diagnostic("Image Src"), diagnostic("Variant Inventory Qty")]
    )
    product = parsed["products"][0]
    product["source_status"] = "active"
    product["images"] = [{"src": "https://private.invalid/a.png"}]
    product["variants"][0]["qty"] = 12
    result = evaluate_import_policy(parsed)
    assert result["review_fields"] == {
        "external_images": 1,
        "inventory_semantics": 1,
        "source_currency_unverifiable": 1,
        "source_publication": 1,
    }


def test_explicit_zero_inventory_warning_requires_review():
    parsed = shopify_parsed({"Variant Inventory Qty": "0"})
    result = evaluate_import_policy(parsed)
    assert result["review_fields"]["inventory_semantics"] == 1
    assert not result["hard_blocks"]


def test_absent_inventory_does_not_guess_location_semantics():
    result = evaluate_import_policy(shopify_parsed())
    assert result["review_fields"] == {"source_currency_unverifiable": 1}
    assert not result["hard_blocks"]


def test_unknown_normalized_fields_are_not_silently_accepted():
    parsed = parsed_fixture()
    parsed["products"][0]["custom-secret-name"] = "secret value"
    parsed["products"][0]["collection"] = ["private collection"]
    parsed["products"][0]["variants"][0]["requires_shipping"] = False
    result = evaluate_import_policy(parsed)
    assert result["review_fields"]["unsupported_fields"] == 1
    assert result["review_fields"]["collection_semantics"] == 1
    assert result["review_fields"]["shipping_semantics"] == 1
    assert "private" not in json.dumps(result)
    assert "secret" not in json.dumps(result)


def test_normalized_body_is_portable_despite_exact_parser_sanitization_notice():
    parsed = shopify_parsed({"Body (HTML)": "<p><b>Text</b><script>hidden()</script></p>"})
    assert parsed["warnings"]
    result = evaluate_import_policy(parsed)
    assert result["accepted_fields"]["body_html"] == 1
    assert result["review_fields"] == {"source_currency_unverifiable": 1}


def test_unknown_body_warning_requires_review():
    result = evaluate_import_policy(parsed_fixture(warnings=[diagnostic("Body (HTML)", "New parser behavior")]))
    assert result["review_fields"]["unsupported_fields"] == 1


def test_exact_catalog_v1_structural_normalizations_do_not_add_review():
    warnings = [diagnostic(field, message) for field, message in import_policy._SAFE_NORMALIZATIONS]
    result = evaluate_import_policy(parsed_fixture(warnings=warnings), source_format="catalog-v1")
    assert result["review_fields"] == {"source_currency_unverifiable": 1}


def test_warning_counts_aggregate_and_decisions_are_sorted():
    result = evaluate_import_policy(
        parsed_fixture(warnings=[diagnostic("Collection"), diagnostic("Tax Code"), diagnostic("Collection", row=3)])
    )
    assert categories(result["staged_warnings"])["collection_semantics"] == 2
    assert list(result["review_fields"]) == sorted(result["review_fields"])
    assert list(result["accepted_fields"]) == sorted(result["accepted_fields"])


def test_permutation_of_warnings_and_product_key_order_has_identical_json():
    parsed = parsed_fixture(warnings=[diagnostic("Tax Code"), diagnostic("Collection"), diagnostic("Published")])
    before = evaluate_import_policy(parsed)
    parsed["warnings"].reverse()
    parsed["products"][0] = dict(reversed(list(parsed["products"][0].items())))
    assert json.dumps(before) == json.dumps(evaluate_import_policy(parsed))


def test_calls_are_reentrant_and_do_not_mutate_inputs_or_share_output():
    parsed = parsed_fixture()
    before = deepcopy(parsed)
    first = evaluate_import_policy(parsed)
    second = evaluate_import_policy(parsed)
    assert first == second
    first["hard_blocks"].append({"category": "mutated", "count": 5})
    first["accepted_fields"]["title"] = 100
    assert second == evaluate_import_policy(parsed)
    assert parsed == before


def test_payload_strings_identifiers_urls_and_digest_never_escape():
    parsed = parsed_fixture(warnings=[diagnostic("UNKNOWN-private-header", "https://private.invalid/secret")])
    parsed["products"][0]["title"] = "SENSITIVE-TITLE"
    parsed["products"][0]["body_html"] = "SENSITIVE-BODY"
    parsed["products"][0]["images"] = [{"src": "https://private.invalid/img", "alt": "SENSITIVE-ALT"}]
    serialized = json.dumps(evaluate_import_policy(parsed))
    for secret in ("SENSITIVE", "private", "secret", "synthetic-shirt", "TEST-01", "001234", "12.30", "https://"):
        assert secret not in serialized


@pytest.mark.parametrize(
    "parsed",
    [
        None,
        [],
        {},
        {"products": None},
        {"products": [None]},
        {"products": [], "errors": "private error"},
        {"products": [], "warnings": "private warning"},
    ],
)
def test_malformed_results_fail_closed_without_source_values(parsed):
    result = evaluate_import_policy(parsed)
    assert result["hard_blocks"]
    assert result["publication_blocked"]
    assert not result["accepted_fields"]
    assert "private" not in json.dumps(result)


@pytest.mark.parametrize("field", ["errors", "warnings"])
def test_missing_diagnostic_collections_are_not_treated_as_clean_parse(field):
    parsed = parsed_fixture()
    del parsed[field]
    result = evaluate_import_policy(parsed)
    assert "invalid_parsed_result" in categories(result["hard_blocks"])
    assert result["accepted_fields"] == {}


def test_rounded_weight_is_explicit_shipping_review():
    parsed = shopify_parsed({"Variant Grams": "1", "Variant Weight Unit": "lb"})
    assert not parsed["errors"]
    result = evaluate_import_policy(parsed)
    assert result["review_fields"]["shipping_semantics"] == 1
    assert result["accepted_fields"]["gram"] == 1
    assert not result["hard_blocks"]


def test_currency_review_counts_products_not_variants():
    parsed = parsed_fixture()
    product = parsed["products"][0]
    product["options"][0]["values"].append("M")
    product["variants"].append(dict(product["variants"][0], sku="TEST-02", option1="M", position=2))
    result = evaluate_import_policy(parsed)
    assert result["review_fields"]["source_currency_unverifiable"] == 1
    assert result["accepted_fields"]["variant_dimensions"] == 2
    assert result["accepted_fields"]["price"] == 2
    assert not result["hard_blocks"]


def test_empty_import_is_never_accepted():
    result = evaluate_import_policy(parsed_fixture(products=[]))
    assert result["hard_blocks"] == [{"category": "empty_import", "count": 1}]
    assert result["accepted_fields"] == {}


@pytest.mark.parametrize("mismatch", [None, "false", 0, 1, [], {}])
def test_currency_context_requires_explicit_boolean(mismatch):
    result = evaluate_import_policy(parsed_fixture(), target_currency_mismatch=mismatch)
    assert "invalid_policy_context" in categories(result["hard_blocks"])


def test_malformed_conflicts_fail_closed():
    result = evaluate_import_policy(parsed_fixture(), conflicts={"reason": "private conflict"})
    assert "invalid_parsed_result" in categories(result["hard_blocks"])


def test_malformed_warning_entry_requires_review():
    result = evaluate_import_policy(parsed_fixture(warnings=["private diagnostic"]))
    assert result["review_fields"]["parser_warning_review"] == 1
    assert "private" not in json.dumps(result)


def test_real_catalog_v1_parser_contract_is_accepted_as_draft_only():
    row = {
        "id": "1",
        "Handle": "synthetic-shirt",
        "Title": "Synthetic Shirt",
        "Status": "1",
        "Variant Type": "1",
        "Variant Price": "12.30",
        "Variant Qty": "0",
        "Variant Grams": "100",
        "Variant Weight": "100.00",
        "Variant Weight Unit": "g",
        "Variant SKU": "TEST-01",
    }
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(CATALOG_V1_HEADERS)
    writer.writerow(CATALOG_V1_EXPLANATION)
    writer.writerow([row.get(header, "") for header in CATALOG_V1_HEADERS])
    parsed = parse_catalog_csv(output.getvalue().encode(), "catalog-v1")
    assert not parsed["errors"]
    result = evaluate_import_policy(parsed, source_format="catalog-v1")
    assert not result["hard_blocks"]
    assert result["review_fields"]["source_currency_unverifiable"] == 1
    assert result["review_fields"]["source_publication"] == 1
    assert result["review_fields"]["inventory_semantics"] == 1


def test_no_network_database_or_filesystem_calls(monkeypatch):
    parsed = parsed_fixture()

    def forbidden(*args, **kwargs):
        raise AssertionError("Policy must remain pure")

    original_import = builtins.__import__

    def guarded_import(name, *args, **kwargs):
        if name.startswith(("sqlalchemy", "app.db", "app.models", "httpx", "requests")):
            forbidden()
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", guarded_import)
    monkeypatch.setattr(socket, "getaddrinfo", forbidden)
    monkeypatch.setattr(socket, "socket", forbidden)
    monkeypatch.setattr(builtins, "open", forbidden)
    importlib.reload(import_policy)
    assert evaluate_import_policy(parsed)["hard_blocks"] == []
