-- Track when a user has customized their profile on Soopi Shop so Clerk user.updated webhooks
-- do not overwrite locally edited full_name / phone (N1-36 / FR-AUTH-03).
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS profile_customized_at TIMESTAMPTZ;
