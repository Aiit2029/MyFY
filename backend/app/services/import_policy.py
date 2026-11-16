"""Pure, versioned import decisions over the bounded catalog parser contract.

No input value (including diagnostic text, field labels, identifiers or URLs) is
returned. Counts are observations, not affected-product totals. ``accepted_fields``
means normalized draft data is portable, not that the source business semantics
or publication are verified. This evaluator neither repairs nor converts data.
"""

import re
from collections import Counter
from collections.abc import Mapping

POLICY_VERSION = 1
_SUPPORTED_FORMATS = frozenset({"shopify", "fecify-v1"})
_HANDLE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z", re.ASCII)
_PRODUCT_FIELDS = frozenset(
    {
        "handle",
        "title",
        "body_html",
        "vendor",
        "tags",
        "options",
        "meta_title",
        "meta_description",
        "source_status",
        "variants",
        "images",
    }
)
_VARIANT_FIELDS = frozenset(
    {
        "title",
        "price",
        "compare_at_price",
        "cost_price",
        "sku",
        "barcode",
        "qty",
        "gram",
        "weight",
        "weight_unit",
        "option1",
        "option2",
        "option3",
        "position",
    }
)
# Exact parser-authored observations that do not change business semantics.
# Matching messages is deliberately exact: unknown/new diagnostics need review.
_SAFE_NORMALIZATIONS = frozenset(
    {
        (
            "Body (HTML)",
            "Description converted to escaped plain paragraphs; formatting, attributes and scripting removed.",
        ),
        (
            "Body（Html）",
            "Description converted to escaped plain paragraphs; formatting, attributes and scripting removed.",
        ),
        ("Body (HTML)", "Large source HTML sanitized before storage; nothing truncated; normalized limit enforced."),
        ("Body（Html）", "Large source HTML sanitized before storage; nothing truncated; normalized limit enforced."),
        ("headers", "Exact Fecify explanatory row skipped; not a product."),
        ("csv", "Known Fecify image-only extra trailing empty cell removed."),
        ("Handle", "Blank continuation handle resolved from an explicit known source id."),
        (
            "Image Position",
            "Orphan image position on variant row ignored: no source URL or alt text; no image inferred.",
        ),
    }
)


def _populated(value):
    """Zero and false can be meaningful source values; whitespace is not."""
    if isinstance(value, str):
        return bool(value.strip())
    return value is not None and value != [] and value != {} and value != ()


def _field_category(field):
    """Classify labels only; never inspect values or echo unknown column names."""
    if not isinstance(field, str):
        return "unsupported_fields"
    name = " ".join(field.casefold().replace("_", " ").split())
    if name in {"status", "source status", "published", "published scope", "publication"}:
        return "source_publication"
    if name in {"image src", "image position", "image alt text", "variant image", "images", "image url"}:
        return "external_images"
    if "currency" in name:
        return "source_currency_unverifiable"
    if any(token in name for token in ("inventory", "location", "stock")) or name in {"qty", "variant qty"}:
        return "inventory_semantics"
    if "fulfillment" in name or "fulfilment" in name:
        return "fulfillment_semantics"
    if "tax" in name:
        return "tax_semantics"
    if any(token in name for token in ("shipping", "weight", "grams")) or name == "gram":
        return "shipping_semantics"
    if "market" in name or name.startswith(("included /", "price /", "compare at price /")):
        return "market_semantics"
    if any(token in name for token in ("translation", "translated", "locale", "language")):
        return "translation_semantics"
    if any(token in name for token in ("metafield", "plugin", "app ", "google shopping")):
        return "plugin_semantics"
    if any(token in name for token in ("collection", "category")):
        return "collection_semantics"
    return "unsupported_fields"


def _valid_identity_text(value, *, required=False):
    return (
        isinstance(value, str)
        and len(value) <= 64
        and value == value.strip()
        and (bool(value) or not required)
        and not any(ord(char) < 32 or ord(char) == 127 for char in value)
    )


def _identity_blocks(products):
    """Defensive checks for normalized identity, not a second CSV parser."""
    blocks = Counter()
    handles, skus = set(), set()
    for product in products:
        if not isinstance(product, Mapping):
            blocks["invalid_parsed_result"] += 1
            continue
        handle = product.get("handle")
        if not isinstance(handle, str) or len(handle) > 255 or not _HANDLE.fullmatch(handle):
            blocks["invalid_identity"] += 1
        elif handle in handles:
            blocks["duplicate_identity"] += 1
        else:
            handles.add(handle)
        variants = product.get("variants")
        if not isinstance(variants, list) or not variants:
            blocks["invalid_identity"] += 1
            continue
        options = product.get("options", [])
        option_names, option_positions = set(), set()
        if not isinstance(options, list) or len(options) > 3:
            blocks["invalid_identity"] += 1
            options = []
        for index, option in enumerate(options, 1):
            if not isinstance(option, Mapping):
                blocks["invalid_identity"] += 1
                continue
            name, position = option.get("name"), option.get("position")
            if not _valid_identity_text(name, required=True) or type(position) is not int or position != index:
                blocks["invalid_identity"] += 1
                continue
            if name.casefold() in option_names:
                blocks["duplicate_identity"] += 1
            option_names.add(name.casefold())
            option_positions.add(position)
            values = option.get("values")
            if (
                not isinstance(values, list)
                or not values
                or any(not _valid_identity_text(value, required=True) for value in values)
            ):
                blocks["invalid_identity"] += 1
        positions, dimensions = set(), set()
        for index, variant in enumerate(variants, 1):
            if not isinstance(variant, Mapping):
                blocks["invalid_parsed_result"] += 1
                continue
            for field in ("sku", "barcode"):
                value = variant.get(field, "")
                if not _valid_identity_text(value):
                    blocks["invalid_identity"] += 1
                elif field == "sku" and value:
                    if value.casefold() in skus:
                        blocks["duplicate_identity"] += 1
                    skus.add(value.casefold())
            position = variant.get("position")
            if type(position) is not int or position != index:
                blocks["invalid_identity"] += 1
            if type(position) is int:
                if position in positions:
                    blocks["duplicate_identity"] += 1
                positions.add(position)
            values = tuple(variant.get(f"option{i}", "") for i in range(1, 4))
            if any(not _valid_identity_text(value) for value in values):
                blocks["invalid_identity"] += 1
                continue
            for i, value in enumerate(values, 1):
                if bool(value) != (i in option_positions):
                    blocks["invalid_identity"] += 1
                elif value and i <= len(options) and isinstance(options[i - 1], Mapping):
                    declared = options[i - 1].get("values")
                    if isinstance(declared, list) and value not in declared:
                        blocks["invalid_identity"] += 1
            identity = tuple(value.casefold() for value in values)
            if identity in dimensions:
                blocks["duplicate_identity"] += 1
            dimensions.add(identity)
    return blocks


def _normalized_fields(products):
    accepted, review = Counter(), Counter()
    for product in products:
        if not isinstance(product, Mapping):
            continue
        for field in ("title", "body_html", "vendor", "tags", "meta_title", "meta_description"):
            if _populated(product.get(field)):
                accepted[field] += 1
        options = product.get("options", [])
        if isinstance(options, list) and options:
            accepted["options"] += len(options)
        if _populated(product.get("source_status")):
            review["source_publication"] += 1
        images = product.get("images", [])
        if isinstance(images, list):
            review["external_images"] += len(images)
        elif _populated(images):
            review["external_images"] += 1
        for field, value in product.items():
            if field not in _PRODUCT_FIELDS and _populated(value):
                review[_field_category(field)] += 1
        variants = product.get("variants", [])
        if not isinstance(variants, list):
            continue
        for variant in variants:
            if not isinstance(variant, Mapping):
                continue
            for field in ("price", "compare_at_price", "cost_price", "sku", "barcode", "gram", "weight", "weight_unit"):
                if _populated(variant.get(field)):
                    accepted[field] += 1
            if any(_populated(variant.get(f"option{i}")) for i in range(1, 4)):
                accepted["variant_dimensions"] += 1
            # A zero is a known normalized default, not evidence of source stock.
            # An explicit source zero is still flagged by the parser's warning.
            if variant.get("qty") not in (None, "", 0, "0"):
                review["inventory_semantics"] += 1
            for field, value in variant.items():
                if field not in _VARIANT_FIELDS and _populated(value):
                    review[_field_category(field)] += 1
    return accepted, review


def _count_issues(value, blocks):
    if isinstance(value, (list, tuple)):
        return len(value)
    blocks["invalid_parsed_result"] += 1
    return 0


def evaluate_import_policy(
    parsed: Mapping,
    *,
    source_format: str = "shopify",
    conflicts=(),
    target_currency_mismatch: bool = False,
) -> dict:
    """Evaluate a parser result without side effects or source-value disclosure.

    ``conflicts`` is the caller's already-resolved conflict list; this module does
    not query existing products. ``target_currency_mismatch`` must be an explicit
    boolean from the caller's target/currency check. A matching declaration never
    verifies source currency: both supported CSV formats lack that provenance.

    Every import stays draft-only (``publication_blocked=True``). A caller may
    create drafts iff ``hard_blocks`` is empty; staged review is not a hard block.
    Lists and field-count dicts are sorted by fixed identifiers for stable JSON.
    A warning and its corresponding normalized metadata are counted using the
    maximum, not their sum, to avoid counting the same observation twice.
    """
    blocks, warnings = Counter(), Counter()
    if not isinstance(source_format, str) or source_format not in _SUPPORTED_FORMATS:
        blocks["unsupported_format"] += 1
    if type(target_currency_mismatch) is not bool:
        blocks["invalid_policy_context"] += 1
    elif target_currency_mismatch:
        blocks["target_currency_mismatch"] += 1
    if not isinstance(parsed, Mapping):
        blocks["invalid_parsed_result"] += 1
        parsed = {}
    errors = _count_issues(parsed.get("errors"), blocks)
    if errors:
        blocks["parser_errors"] += errors
    conflict_count = _count_issues(conflicts, blocks)
    if conflict_count:
        blocks["conflicts"] += conflict_count
    products = parsed.get("products", [])
    if not isinstance(products, list):
        blocks["invalid_parsed_result"] += 1
        products = []
    if not products:
        blocks["empty_import"] += 1
    blocks.update(_identity_blocks(products))
    accepted, normalized_review = _normalized_fields(products)
    diagnostics = parsed.get("warnings")
    if not isinstance(diagnostics, (list, tuple)):
        blocks["invalid_parsed_result"] += 1
        diagnostics = []
    for diagnostic in diagnostics:
        if not isinstance(diagnostic, Mapping):
            warnings["parser_warning_review"] += 1
            continue
        field, message = diagnostic.get("field"), diagnostic.get("message")
        if isinstance(field, str) and isinstance(message, str) and (field, message) in _SAFE_NORMALIZATIONS:
            continue
        warnings[_field_category(field)] += 1
    for category, count in normalized_review.items():
        warnings[category] = max(warnings[category], count)
    if products and isinstance(source_format, str) and source_format in _SUPPORTED_FORMATS:
        warnings["source_currency_unverifiable"] = max(warnings["source_currency_unverifiable"], len(products))
    # There are no usable draft fields in a rejected batch, even if a partial
    # parser result happened to contain normalized products.
    if blocks:
        accepted.clear()
    accepted_fields = dict(sorted((field, count) for field, count in accepted.items() if count))
    review_fields = dict(sorted((field, count) for field, count in warnings.items() if count))
    hard_blocks = [{"category": category, "count": count} for category, count in sorted(blocks.items()) if count]
    staged_warnings = [{"category": category, "count": count} for category, count in review_fields.items()]
    decisions = [dict(item, decision="hard_block") for item in hard_blocks]
    decisions.extend(dict(item, decision="staged_review") for item in staged_warnings)
    decisions.extend(
        {"category": field, "count": count, "decision": "auto_accept"} for field, count in accepted_fields.items()
    )
    return {
        "version": POLICY_VERSION,
        "policy_decisions": sorted(decisions, key=lambda item: (item["category"], item["decision"])),
        "review_required": bool(review_fields),
        "publication_blocked": True,
        "hard_blocks": hard_blocks,
        "staged_warnings": staged_warnings,
        "accepted_fields": accepted_fields,
        "review_fields": review_fields,
    }
