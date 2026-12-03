-- Found by the goal-scale load test (sim/load.ts): owner page, checkpoints and pipeline scanned events/messages.
CREATE INDEX IF NOT EXISTS events_track_subject_idx ON events (track, subject_id);
CREATE INDEX IF NOT EXISTS events_track_created_idx ON events (track, created_at);
CREATE INDEX IF NOT EXISTS messages_prospect_idx ON messages (prospect_id, channel, direction);
CREATE INDEX IF NOT EXISTS reviews_preview_idx ON reviews (preview_id, id DESC);
