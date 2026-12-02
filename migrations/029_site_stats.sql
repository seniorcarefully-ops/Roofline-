-- Where a lead came from, and simple daily counts on live customer sites (no cookies, no personal data).
ALTER TABLE leads ADD COLUMN source text NOT NULL DEFAULT 'website';
CREATE TABLE site_stats (
  prospect_id bigint NOT NULL REFERENCES prospects(id),
  day         date NOT NULL,
  visits      integer NOT NULL DEFAULT 0,
  calls       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (prospect_id, day)
);
