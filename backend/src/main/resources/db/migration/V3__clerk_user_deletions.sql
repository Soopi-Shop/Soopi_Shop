-- Persist deletion events even when they arrive before user.created/JIT provisioning.
-- No FK: the Clerk identity may never have existed in the local users table.
CREATE TABLE clerk_user_deletions (
    clerk_user_id VARCHAR(255) PRIMARY KEY,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
