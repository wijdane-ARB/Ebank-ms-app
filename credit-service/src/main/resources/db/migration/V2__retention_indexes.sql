-- Additive only; no historical credit, decision or active association is modified.
CREATE INDEX IF NOT EXISTS ix_grant_expiry ON telegram_grants(expires_at) WHERE credit_reference IS NULL;
CREATE INDEX IF NOT EXISTS ix_link_pending_expiry ON telegram_links(expires_at) WHERE telegram_user_id IS NULL;
