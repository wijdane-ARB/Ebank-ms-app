CREATE TABLE credit_notifications (
    event_id uuid PRIMARY KEY,
    reference varchar(48) NOT NULL,
    owner_key varchar(64) NOT NULL,
    channel varchar(16) NOT NULL CHECK (channel IN ('ANGULAR','TELEGRAM')),
    status varchar(16) NOT NULL CHECK (status IN ('ACCEPTED','REJECTED')),
    occurred_at timestamp(6) with time zone NOT NULL
);
CREATE INDEX ix_notifications_owner_event ON credit_notifications(owner_key,occurred_at DESC,event_id DESC);
