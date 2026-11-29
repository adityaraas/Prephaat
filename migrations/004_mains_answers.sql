CREATE TABLE mains_answers (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  prompt_date DATE NOT NULL,
  question JSONB NOT NULL,
  answer TEXT NOT NULL,
  word_count INTEGER NOT NULL CHECK (word_count > 0),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, id)
);
CREATE INDEX mains_answers_recent_idx ON mains_answers (account_id, submitted_at DESC, id DESC);
