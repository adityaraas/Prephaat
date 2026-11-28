import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync('public/home.js', 'utf8');
const bootstrap = source.slice(source.lastIndexOf('(async () => {'));
for (const stage of ['prelims', 'mains']) {
  let loaded;
  const context = {
    requireSession: async () => ({ account: { name: 'Test learner' } }),
    SiteProfile: { setAccount() {} },
    PrepDesk: { setAccount() {} },
    TodayDashboard: { setAccount() {} },
    document: { getElementById: () => ({ textContent: '' }) },
    testPage: true,
    testParams: new URLSearchParams({ stage, testId: stage === 'prelims' ? 'mock-1' : 'mains-gs' }),
    quizEl: { hidden: true }, quizBoard: { innerHTML: '' },
    loadTest: async (id) => { loaded = id; },
    fetch: () => { throw new Error('Test startup must not fetch dashboard data'); },
  };
  await vm.runInNewContext(bootstrap, context);
  assert.equal(context.quizEl.hidden, false);
  assert.equal(context.quizStage, stage);
  assert.equal(loaded, context.testParams.get('testId'));
}
const start = source.indexOf('function testStartLink(');
const end = source.indexOf('function threeLineExplanation(', start);
const subjects = ['history', 'geography', 'polity', 'economy', 'science', 'environment'];
const stages = ['prelims', 'mains'].map(quizStage => ({
  dataset: {quizStage},
  setAttribute(name, value) { this[name] = value; },
}));
const picker = {
  quizStagesEl: {querySelectorAll: () => stages},
  quizPick: {innerHTML: ''},
  quizSubjects: [...subjects, 'current', 'ethics', 'survey'].map(id => ({id, title: id})),
  NCERT_IDS: subjects,
  escapeHtml: String,
};
for (const quizStage of ['prelims', 'mains']) {
  vm.runInNewContext(source.slice(start, end) + '\nrenderQuizPick();', {...picker, quizStage});
  const hrefs = [...picker.quizPick.innerHTML.matchAll(/href="\/home\?stage=(prelims|mains)&testId=([^"]+)"/g)];
  const expected = quizStage === 'prelims'
    ? ['mock', ...subjects.map(id => 'subject-' + id)].flatMap(prefix => [1, 2, 3, 4, 5].map(number => prefix + '-' + number))
    : ['mains-gs', ...subjects.map(id => 'mains-subject-' + id)];
  assert.deepEqual(hrefs.map(match => match[2]), expected);
  assert(hrefs.every(match => match[1] === quizStage));
  assert.deepEqual(stages.map(button => button['aria-pressed']), stages.map(button => String(button.dataset.quizStage === quizStage)));
}
const html = readFileSync('public/home.html', 'utf8');
assert.match(html, /<details class="quiz-history" id="quiz-history">/);
assert(!html.includes('id="tracker"'));
console.log('PASS: All Prelims and Mains tests retain their routes, and the standalone test starts without dashboard requests.');
