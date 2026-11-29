#!/usr/bin/env bash
# Isolated TEST database only; additive synthetic records. Run from medusa/server.
# Needs PostgreSQL running, TEST seed, Python3, jq and psql. No API server needed.
set -euo pipefail
set -a
source .env
set +a
export PATH=/usr/lib/postgresql/17/bin:$PATH
mkdir -p .import-reports
run_dir=$(mktemp -d .import-reports/verify-XXXXXX)
export TASK02_RUN_DIR="$run_dir"
python3 - <<'PY'
import csv,os,pathlib
out=pathlib.Path(os.environ['TASK02_RUN_DIR']); suffix=out.name.lower()
for fmt in ['shopify','catalog']:
    source=pathlib.Path('src/import/__fixtures__')/f'synthetic-{fmt}-valid.csv'
    rows=list(csv.reader(source.open())); header=rows[0]
    for row in rows[2 if fmt=='catalog' else 1:]:
        for field in ['Handle','Variant SKU']:
            n=header.index(field)
            if row[n]: row[n]+='-'+suffix
    with (out/f'synthetic-{fmt}.csv').open('w') as f: csv.writer(f).writerows(rows)
PY
counts() { psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL UNION ALL SELECT 'prices',count(*) FROM price WHERE deleted_at IS NULL UNION ALL SELECT 'stock',count(*) FROM inventory_level WHERE deleted_at IS NULL"; }
run_import() { npm run import:products -- "$@" > "$run_dir/last-command.log" 2>&1 || { tail -15 "$run_dir/last-command.log"; return 1; }; }
base=(--file "$run_dir/synthetic-shopify.csv" --format shopify --sales-channel 'TEST Shop A' --currency usd)
counts > "$run_dir/before"
run_import "${base[@]}" --report "$run_dir/dry.json"
counts > "$run_dir/after-dry"
diff -u "$run_dir/before" "$run_dir/after-dry"
if run_import --file src/import/__fixtures__/synthetic-shopify-errors.csv --format shopify --sales-channel 'TEST Shop A' --report "$run_dir/errors.json"; then echo 'Expected error fixture failure'; exit 1; fi
counts > "$run_dir/after-errors"
diff -u "$run_dir/before" "$run_dir/after-errors"
run_import "${base[@]}" --commit --report "$run_dir/commit.json"
jq -e '.summary.create==3 and .summary.committed==3' "$run_dir/commit.json" >/dev/null
counts > "$run_dir/before-repeat"
run_import "${base[@]}" --commit --report "$run_dir/repeat.json"
counts > "$run_dir/after-repeat"
diff -u "$run_dir/before-repeat" "$run_dir/after-repeat"
jq -e '.summary.unchanged==3 and .summary.committed==0' "$run_dir/repeat.json" >/dev/null
run_import --file "$run_dir/synthetic-catalog.csv" --format catalog-v1 --sales-channel 'TEST Shop A' --commit --report "$run_dir/no-currency.json"
# Explicit content update checks SKU identity matching and actual workflow update path.
python3 - <<'PY'
import csv,os,pathlib
p=pathlib.Path(os.environ['TASK02_RUN_DIR'])/'synthetic-shopify.csv'
rows=list(csv.reader(p.open())); h=rows[0]
for r in rows[1:]:
    if r[h.index('Variant Price')]: r[h.index('Variant Price')]='19.95'
with p.open('w') as f: csv.writer(f).writerows(rows)
PY
run_import "${base[@]}" --commit --report "$run_dir/update.json"
jq -e '.summary.update==3 and .summary.create==0 and .summary.committed==3' "$run_dir/update.json" >/dev/null
# Bind SQL to generated source handles, never interpolate arbitrary external input.
TASK02_SUFFIX=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]')
psql "$DATABASE_URL" -v suffix="$TASK02_SUFFIX" -At <<'SQL' > "$run_dir/assertions"
SELECT count(*)=4 AND bool_and(p.status='draft') AND bool_and(p.metadata->'myfy_import'->>'state'='needs_review') FROM product p WHERE p.handle LIKE '%-' || :'suffix' AND p.deleted_at IS NULL;
SELECT count(*)=4 FROM product p JOIN product_sales_channel l ON l.product_id=p.id JOIN sales_channel sc ON sc.id=l.sales_channel_id WHERE p.handle LIKE '%-' || :'suffix' AND sc.name='TEST Shop A' AND l.deleted_at IS NULL;
SELECT count(*)=0 FROM product p JOIN product_variant v ON v.product_id=p.id JOIN product_variant_price_set vs ON vs.variant_id=v.id JOIN price pr ON pr.price_set_id=vs.price_set_id WHERE p.handle='test-catalog-import-' || :'suffix' AND pr.deleted_at IS NULL;
SELECT v.metadata->'myfy_import'->>'raw_qty'='3' AND v.metadata->'myfy_import'->'raw_prices'->0->>'amount'='15.50' FROM product_variant v JOIN product p ON p.id=v.product_id WHERE p.handle='test-catalog-import-' || :'suffix';
SELECT count(*)=6 AND bool_and(pr.amount=19.95) FROM product p JOIN product_variant v ON v.product_id=p.id JOIN product_variant_price_set vs ON vs.variant_id=v.id JOIN price pr ON pr.price_set_id=vs.price_set_id WHERE p.handle LIKE 'test-import-%-' || :'suffix' AND pr.deleted_at IS NULL;
SQL
[ "$(tr -d '\n' < "$run_dir/assertions")" = 'ttttt' ]
counts > "$run_dir/final"
echo 'All integration assertions passed; summaries:'
for step in dry errors commit repeat no-currency update; do jq -c --arg step "$step" '{step:$step,summary}' "$run_dir/$step.json"; done
cat "$run_dir/before" "$run_dir/final"
echo "Local artifacts: $run_dir"
