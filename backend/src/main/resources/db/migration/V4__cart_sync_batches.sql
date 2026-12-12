-- Idempotency log for POST /api/v1/cart/sync batches (BF-03, N1-34).
-- Recorded inside the same transaction that mutates cart_items so retrying a sync batch
-- whose HTTP response was lost is applied at most once per cart and returns its original warnings.
CREATE TABLE IF NOT EXISTS cart_sync_batches (
    cart_id        BIGINT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    sync_id        VARCHAR(100) NOT NULL,
    warnings_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    applied_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (cart_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_sync_batches_applied_at
    ON cart_sync_batches (applied_at);
