import { sql } from "./db.ts";
import { indiaDate, sourceStoryKey, type StudyIssue } from "./current-affairs-study.ts";
import { getCurrentAffairsIssues } from "./current-affairs.ts";

const gsPaper = (paper?: string): StudyIssue['gsPaper'] => ({
  'GS I':'GS1','GS II':'GS2','GS III':'GS3','GS IV':'GS4',
  'GS1':'GS1','GS2':'GS2','GS3':'GS3','GS4':'GS4',
} as Record<string, StudyIssue['gsPaper']>)[paper ?? ''] ?? 'Prelims';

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
    // Enrich records created before the revision-card fields existed. The JSON
    // issue remains the canonical payload so old snapshots need no rewrite.
    await tx`UPDATE current_affairs_issues SET issue = issue || jsonb_build_object(
      'gsPaper', COALESCE(issue->>'gsPaper', CASE regexp_replace(upper(COALESCE(issue #>> '{syllabus,0,paper}', '')), '\\s', '', 'g') WHEN 'GSI' THEN 'GS1' WHEN 'GSII' THEN 'GS2' WHEN 'GSIII' THEN 'GS3' WHEN 'GSIV' THEN 'GS4' ELSE 'Prelims' END),
      'subject', COALESCE(issue->>'subject', issue #>> '{syllabus,0,subject}', NULLIF(issue->>'kind',''), 'General Studies'),
      'whyMatters', COALESCE(issue->>'whyMatters', issue #>> '{syllabus,0,relevance}', issue->>'whyInNews', 'Connect this development with the relevant UPSC syllabus and its policy implications.'),
      'keywords', COALESCE(issue->'keywords', issue->'topics', '[]'::jsonb)
    ) WHERE NOT (issue ? 'gsPaper' AND issue ? 'subject' AND issue ? 'whyMatters' AND issue ? 'keywords')`;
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
    issue: sql.json({ ...issue,
      gsPaper: issue.gsPaper ?? gsPaper(issue.syllabus?.[0]?.paper),
      subject: issue.subject ?? issue.syllabus?.[0]?.subject ?? issue.topics?.[0] ?? 'General Studies',
      whyMatters: issue.whyMatters ?? issue.syllabus?.[0]?.relevance ?? issue.whyInNews,
      keywords: issue.keywords ?? issue.topics?.slice(0, 3) ?? [],
    }),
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
