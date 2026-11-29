import { sql } from "./db.ts";
import { currentAffairsCardFields, indiaDate, sourceStoryKey, type StudyIssue } from "./current-affairs-study.ts";
import { getCurrentAffairsIssues } from "./current-affairs.ts";

export async function ensureCurrentAffairsTable() {
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('current_affairs_issues_schema'))`;
    await tx`
      CREATE TABLE IF NOT EXISTS current_affairs_issues (
        source_key TEXT PRIMARY KEY,
        published DATE NOT NULL,
        issue JSONB NOT NULL
      )
    `;
    await tx`
      CREATE INDEX IF NOT EXISTS current_affairs_issues_published_idx
      ON current_affairs_issues (published)
    `;
    const legacy = await tx<{ source_key: string; issue: StudyIssue }[]>`
      SELECT source_key, issue FROM current_affairs_issues
      WHERE NOT (issue ? 'cardSummary')
      FOR UPDATE
    `;
    if (legacy.length) {
      const fields = Object.fromEntries(legacy.map(row => [row.source_key, currentAffairsCardFields(row.issue)]));
      await tx`
        UPDATE current_affairs_issues AS stories SET issue = stories.issue || fields.value
        FROM jsonb_each(${tx.json(fields)}::jsonb) AS fields
        WHERE stories.source_key = fields.key
      `;
    }
  });
}

export async function loadSavedCurrentAffairs() {
  const today = indiaDate();
  const rows = await sql<{ issue: StudyIssue }[]>`
    SELECT issue FROM current_affairs_issues
    WHERE published BETWEEN ${today}::date - INTERVAL '18 months' AND ${today}::date
  `;
  return rows.map(row => row.issue);
}

export async function collectCurrentAffairs() {
  const { issues, liveAvailable } = await getCurrentAffairsIssues();
  if (!liveAvailable) throw new Error("No eligible current affairs returned by live sources.");

  const rows = issues.map(issue => ({
    source_key: sourceStoryKey(new URL(issue.url)),
    published: issue.published,
    issue: sql.json({ ...issue, ...currentAffairsCardFields(issue) }),
  })).sort((a, b) => a.source_key.localeCompare(b.source_key));
  await sql`
    INSERT INTO current_affairs_issues ${sql(rows, "source_key", "published", "issue")}
    ON CONFLICT (source_key) DO UPDATE
    SET published = EXCLUDED.published,
        issue = jsonb_set(EXCLUDED.issue, '{id}', current_affairs_issues.issue->'id')
    WHERE current_affairs_issues.issue IS DISTINCT FROM
      jsonb_set(EXCLUDED.issue, '{id}', current_affairs_issues.issue->'id')
  `;
  return rows.length;
}
