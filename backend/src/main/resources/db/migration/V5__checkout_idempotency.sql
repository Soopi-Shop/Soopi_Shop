-- Durable idempotency anchor for checkout requests.
-- Redis handles request coordination and response replay; this unique key
-- prevents duplicate orders if the Redis result is missing after a process restart.
ALTER TABLE orders
    ADD COLUMN idempotency_key VARCHAR(128),
    ADD COLUMN idempotency_request_hash VARCHAR(64),
    ADD CONSTRAINT chk_orders_idempotency_fields CHECK (
        (idempotency_key IS NULL AND idempotency_request_hash IS NULL)
        OR (idempotency_key IS NOT NULL AND idempotency_request_hash IS NOT NULL
            AND length(idempotency_request_hash) = 64)
    );

CREATE UNIQUE INDEX uq_orders_user_idempotency_key
    ON orders (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
