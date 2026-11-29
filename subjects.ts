import { readFile } from 'node:fs/promises';
import { sql } from './db.ts';
import { readSyllabusSeed, type SyllabusNode } from './syllabus-seed.ts';

type SubjectDefinition = {
  slug: string;
  title: string;
  notesUrl: string;
  practiceSubject: string;
  prelimsRoots: string[];
  mainsRoots: string[];
  pyqTopics?: Record<string, string[]>;
  topicNotes?: Record<string, string>;
};
type SubjectConfig = { version: number; exam: string; source: string; subjects: SubjectDefinition[] };
type PyqArchive = {
  papers: Array<{ exam: string; stage: string; questions: Array<{ id: string; topic?: string }> }>;
};

export class SubjectPageError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const configPath = new URL('./data/subject-pages.seed.json', import.meta.url);
const pyqPath = new URL('./public/data/pyq-upsc.json', import.meta.url);
const category = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function checklistTopics(root: string, children: Map<string, SyllabusNode[]>): SyllabusNode[] {
  return (children.get(root) ?? []).flatMap(node => {
    if (node.node_type === 'subtopic' || (node.node_type === 'topic' && !children.has(node.id))) return [node];
    return checklistTopics(node.id, children);
  });
}

export async function getSubjectPage(slug: string) {
  const [seed, configJson, pyqJson] = await Promise.all([
    readSyllabusSeed(), readFile(configPath, 'utf8'), readFile(pyqPath, 'utf8'),
  ]);
  const settings = JSON.parse(configJson) as SubjectConfig;
  if (settings.version !== 1 || settings.exam !== 'upsc' || !Array.isArray(settings.subjects)) {
    throw new SubjectPageError('Subject syllabus seed is invalid.', 500);
  }
  const definition = settings.subjects.find(subject => subject.slug === slug);
  if (!definition) throw new SubjectPageError('Subject page not found.', 404);
  const source = seed.sources[settings.source];
  if (!source) throw new SubjectPageError('Official syllabus source is missing.', 500);

  const archive = JSON.parse(pyqJson) as PyqArchive;
  const nodes = new Map(seed.nodes.map(node => [node.id, node]));
  const children = new Map<string, SyllabusNode[]>();
  for (const node of seed.nodes) {
    if (!node.parent_id) continue;
    const group = children.get(node.parent_id) ?? [];
    group.push(node);
    children.set(node.parent_id, group);
  }
  for (const group of children.values()) group.sort((a, b) => a.display_order - b.display_order);

  const stages = [
    { key: 'prelims', title: 'Prelims', roots: definition.prelimsRoots },
    { key: 'mains', title: 'Mains', roots: definition.mainsRoots },
  ].map(({ key, title, roots }) => {
    if (roots.some(id => !id.startsWith('upsc.' + key + '.') || !nodes.has(id))) {
      throw new SubjectPageError('A syllabus root is missing or assigned to the wrong exam stage.', 500);
    }
    const questions = archive.papers.filter(paper => paper.exam === 'upsc' && paper.stage === key)
      .flatMap(paper => paper.questions);
    const topics = new Map<string, ReturnType<typeof topic>>();
    function topic(node: SyllabusNode) {
      const shortId = node.id.split('.').at(-1)!;
      const aliases = definition!.pyqTopics?.[node.id] ?? definition!.pyqTopics?.[shortId] ?? [node.name];
      const categories = new Set(aliases.map(category));
      const matches = new Set(questions.filter(question => categories.has(category(question.topic ?? '')))
        .map(question => question.id));
      const notesUrl = definition!.topicNotes?.[node.id] ?? definition!.topicNotes?.[shortId];
      return {
        id: node.id,
        title: node.name,
        pyqCount: matches.size,
        notesUrl: notesUrl ?? definition!.notesUrl,
        topicNotes: Boolean(notesUrl),
        practiceUrl: '/home?practice=' + encodeURIComponent(definition!.practiceSubject) + '#quiz',
      };
    }
    for (const root of roots) {
      for (const node of checklistTopics(root, children)) topics.set(node.id, topic(node));
    }
    return { key, title, topics: [...topics.values()] };
  });
  return { subject: { slug, title: definition.title, stages, source } };
}

export async function getSubjectProgress(accountId: number, slug: string) {
  const page = await getSubjectPage(slug);
  const topicIds = page.subject.stages.flatMap(stage => stage.topics.map(topic => topic.id));
  if (!topicIds.length) return { completed: [] as string[] };
  const rows = await sql<{ topic_id: string }[]>`
    SELECT topic_id FROM subject_topic_progress
    WHERE account_id = ${accountId} AND subject_slug = ${slug}
      AND completed AND topic_id = ANY(${sql.array(topicIds)}::text[])
  `;
  return { completed: rows.map(row => row.topic_id) };
}

export async function setSubjectTopicProgress(accountId: number, slug: string, topicId: string, completed: boolean) {
  if (typeof topicId !== 'string' || topicId.length > 500 || typeof completed !== 'boolean') {
    throw new SubjectPageError('Invalid topic progress update.');
  }
  const page = await getSubjectPage(slug);
  if (!page.subject.stages.some(stage => stage.topics.some(topic => topic.id === topicId))) {
    throw new SubjectPageError('That topic is not part of this subject.', 404);
  }
  await sql`
    INSERT INTO subject_topic_progress (account_id, subject_slug, topic_id, completed)
    VALUES (${accountId}, ${slug}, ${topicId}, ${completed})
    ON CONFLICT (account_id, subject_slug, topic_id)
    DO UPDATE SET completed = EXCLUDED.completed, updated_at = NOW()
  `;
  return { topicId, completed };
}
