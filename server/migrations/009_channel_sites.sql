-- Notification channels can cover every site (the default, as before) or only chosen sites, so
-- each team or client can get alerts for its own sites in its own Discord channel.

ALTER TABLE notification_channels
  ADD COLUMN all_sites boolean NOT NULL DEFAULT true;

CREATE TABLE notification_channel_sites (
  channel_id uuid NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
  site_id    uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  PRIMARY KEY (channel_id, site_id)
);
CREATE INDEX notification_channel_sites_site_idx ON notification_channel_sites (site_id);

-- The parts of a site an outage has already alerted about, so a part that fails later in the
-- same outage gets its own message instead of going unnoticed.
ALTER TABLE incidents
  ADD COLUMN alerted_parts text[] NOT NULL DEFAULT '{}';
