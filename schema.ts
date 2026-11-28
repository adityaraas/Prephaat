import { sql } from "./db.ts";
import { runMigrations } from './migrations.ts';

export async function ensureAuthTables() {
  await sql`
    CREATE TABLE IF NOT EXISTS accounts (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      mobile_no VARCHAR(10),
      email VARCHAR(160) NOT NULL UNIQUE,
      password_hash TEXT,
      google_id VARCHAR(64) UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`ALTER TABLE accounts ALTER COLUMN mobile_no DROP NOT NULL`;
  await sql`ALTER TABLE accounts ALTER COLUMN password_hash DROP NOT NULL`;
  await sql`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS google_id VARCHAR(64) UNIQUE`;

  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id SERIAL PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      subject VARCHAR(40) NOT NULL,
      correct INTEGER NOT NULL,
      total INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS stage VARCHAR(16) NOT NULL DEFAULT 'prelims'`;
  await sql`ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS test_id VARCHAR(80) NOT NULL DEFAULT 'subject-history-1'`;
  await sql`ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS score NUMERIC(8,2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS max_score NUMERIC(8,2) NOT NULL DEFAULT 0`;

  await sql`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'student'`;
  await sql`UPDATE accounts SET role = 'student' WHERE role IS NULL OR role NOT IN ('student', 'faculty', 'admin')`;
  await sql`ALTER TABLE accounts ALTER COLUMN role SET DEFAULT 'student'`;
  await sql`ALTER TABLE accounts ALTER COLUMN role SET NOT NULL`;
  await sql`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_role_check' AND conrelid = 'accounts'::regclass) THEN
        ALTER TABLE accounts ADD CONSTRAINT accounts_role_check CHECK (role IN ('student', 'faculty', 'admin'));
      END IF;
    END $$
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS quiz_answers (
      id SERIAL PRIMARY KEY,
      attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      options JSONB NOT NULL,
      chosen INTEGER NOT NULL,
      correct_index INTEGER NOT NULL,
      ok BOOLEAN NOT NULL,
      explain TEXT NOT NULL
    )
  `;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS response TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS marks_awarded NUMERIC(6,2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS max_marks INTEGER NOT NULL DEFAULT 2`;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS word_limit INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS time_spent_ms INTEGER`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_attempts_prelims_account_date_idx
    ON quiz_attempts (account_id, created_at, id) WHERE stage = 'prelims'`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_answers_attempt_idx ON quiz_answers (attempt_id, id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS study_materials (
      id SERIAL PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      subject VARCHAR(40) NOT NULL,
      title VARCHAR(200) NOT NULL,
      body TEXT NOT NULL,
      class_tag VARCHAR(40),
      published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS planner_settings (
      account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      exam_date DATE,
      daily_hours NUMERIC(5,2) CHECK (daily_hours BETWEEN 0.25 AND 16),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS planner_checklist_tasks (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      task_index SMALLINT NOT NULL CHECK (task_index BETWEEN 0 AND 3),
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (account_id, date, task_index)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS planner_blocks (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      id VARCHAR(100) NOT NULL,
      date DATE NOT NULL,
      start_time TIME NOT NULL,
      duration INTEGER NOT NULL CHECK (duration BETWEEN 5 AND 480),
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('study','revision')),
      subject VARCHAR(40),
      title VARCHAR(200) NOT NULL,
      linked_material VARCHAR(500),
      checklist_task SMALLINT CHECK (checklist_task BETWEEN 0 AND 3),
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ,
      PRIMARY KEY (account_id,id),
      CHECK (EXTRACT(HOUR FROM start_time)*60+EXTRACT(MINUTE FROM start_time)+duration <= 1440)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS planner_blocks_by_day ON planner_blocks(account_id,date) WHERE deleted_at IS NULL`;
  await sql`
    CREATE TABLE IF NOT EXISTS planner_migrations (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      client_id VARCHAR(36) NOT NULL,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(account_id,client_id)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS planner_operations (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      operation_id VARCHAR(36) NOT NULL,
      fingerprint VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(account_id,operation_id)
    )
  `;
  await runMigrations();
}
