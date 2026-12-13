-- Notification channels managed from the dashboard. Only Discord webhooks for now; `kind` and
-- `events` leave room for other services and other alert types later.

CREATE TABLE notification_channels (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text        NOT NULL,
  kind         text        NOT NULL DEFAULT 'discord' CHECK (kind IN ('discord')),
  -- Secret: whoever has it can post to the channel. Only a masked form is sent to the dashboard.
  webhook_url  text        NOT NULL,
  -- 'site_down' covers both "is down" and "is back up"
  events       text[]      NOT NULL DEFAULT '{site_down}',
  enabled      boolean     NOT NULL DEFAULT true,

  -- Outcome of the last delivery, shown in the dashboard
  last_sent_at timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
