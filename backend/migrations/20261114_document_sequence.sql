-- MySQL 8 / InnoDB. Select the intended database explicitly before execution.
-- Additive only: no USE, DROP, UPDATE of historical financial rows, or counter reseeding.
CREATE TABLE IF NOT EXISTS document_sequence (
    kind VARCHAR(16) NOT NULL,
    value BIGINT NOT NULL,
    PRIMARY KEY (kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Application lazily creates ORDER / REFUND rows using atomic UPSERT.
-- Do not truncate/reset this table. New identifiers use V2-ORDER-/V2-REFUND- namespace.
-- Before rollout: stop old writers and audit legacy processing refunds which old code
-- already counted in order.refunded_amount. Reconcile manually against real records;
-- this migration intentionally makes no guesses and changes no historical amounts.
