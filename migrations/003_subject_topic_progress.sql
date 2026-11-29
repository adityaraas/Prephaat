CREATE TABLE subject_topic_progress (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  subject_slug TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(account_id, subject_slug, topic_id)
);
CREATE INDEX subject_topic_progress_by_account ON subject_topic_progress(account_id,subject_slug) WHERE completed;
