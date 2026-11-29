(() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const slug = location.pathname.split('/').filter(Boolean).at(-1);
  const byId = id => document.getElementById(id);
  const stages = byId('subject-stages');
  const bar = byId('subject-progress-bar');
  const progressStatus = byId('progress-status');
  const endpoint = '/api/subjects/' + encodeURIComponent(slug);
  let total = 0;
  let completed = new Set();
  let canSave = false;
  let signedIn = false;

  function updateProgress() {
    const count = completed.size;
    bar.max = total || 1;
    bar.value = count;
    const label = `${count} of ${total} topics completed`;
    bar.setAttribute('aria-valuetext', label);
    byId('progress-percent').textContent = (total ? Math.round(count * 100 / total) : 0) + '%';
    byId('progress-count').textContent = label;
  }

  function renderTopic(topic) {
    const notes = signedIn ? topic.notesUrl : '/login';
    const practice = signedIn ? topic.practiceUrl : '/login';
    return `<li class="subject-topic">
      <label class="subject-topic-check">
        <input type="checkbox" data-topic="${escape(topic.id)}" ${completed.has(topic.id) ? 'checked' : ''} ${canSave ? '' : 'disabled'}>
        <span>${escape(topic.title)}</span>
      </label>
      <div class="subject-topic-resources">
        <a href="${escape(notes)}" ${signedIn ? '' : 'title="Sign in to open notes"'}>${topic.topicNotes ? 'Linked notes' : 'Subject notes'}</a>
        <span class="pyq-count">${topic.pyqCount} related ${topic.pyqCount === 1 ? 'PYQ' : 'PYQs'}</span>
        <a class="practice-link" href="${escape(practice)}" ${signedIn ? 'title="Open subject MCQs"' : 'title="Sign in to practise"'}>Practice MCQs</a>
      </div>
    </li>`;
  }

  function render(subject) {
    byId('subject-title').textContent = subject.title;
    document.title = subject.title + ' Syllabus | Crack IAS';
    byId('subject-intro').textContent = 'UPSC Civil Services General Studies syllabus';
    byId('progress-banner').hidden = signedIn;
    stages.innerHTML = subject.stages.map(stage => `<section class="subject-stage" aria-labelledby="stage-${stage.key}">
      <div class="stage-heading">
        <h2 id="stage-${stage.key}">${stage.title}</h2>
        <span>${stage.topics.length} topics</span>
      </div>
      ${stage.topics.length ? `<ul class="subject-topic-list">${stage.topics.map(renderTopic).join('')}</ul>` :
        `<p class="subject-no-topics">UPSC lists no separate ${escape(subject.title)} topics in the ${stage.title} General Studies syllabus.</p>`}
    </section>`).join('');
    byId('subject-source').innerHTML = `<a href="${escape(subject.source.url)}" target="_blank" rel="noopener noreferrer">Official UPSC syllabus, Section III</a>.
      Related PYQ counts use the available archive and its topic labels. A question can appear under several related topics. MCQ sets cover the subject.`;
    updateProgress();
  }

  stages.addEventListener('change', async event => {
    const input = event.target.closest('[data-topic]');
    if (!input || !canSave) return;
    const topicId = input.dataset.topic;
    input.disabled = true;
    progressStatus.textContent = '';
    try {
      const response = await fetch(endpoint + '/progress', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic_id: topicId, completed: input.checked }),
      });
      if (!response.ok) throw new Error('Could not save progress. Try again.');
      const result = await response.json();
      if (result.completed) completed.add(topicId);
      else completed.delete(topicId);
      updateProgress();
    } catch (error) {
      input.checked = completed.has(topicId);
      progressStatus.textContent = error.message;
    } finally {
      input.disabled = false;
    }
  });

  async function start() {
    try {
      const [response, session] = await Promise.all([
        fetch(endpoint),
        fetch('/api/me', { cache: 'no-store' }).catch(() => null),
      ]);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load the syllabus.');
      const { subject } = data;
      total = subject.stages.reduce((sum, stage) => sum + stage.topics.length, 0);
      signedIn = Boolean(session?.ok);
      if (signedIn) {
        try {
          const progress = await fetch(endpoint + '/progress', { cache: 'no-store' });
          if (!progress.ok) throw new Error();
          completed = new Set((await progress.json()).completed);
          canSave = true;
        } catch {
          progressStatus.textContent = 'Could not load saved progress. Refresh the page to try again.';
        }
      }
      render(subject);
    } catch (error) {
      byId('subject-title').textContent = 'Syllabus unavailable';
      byId('subject-intro').textContent = error.message;
      byId('subject-progress').hidden = true;
      stages.textContent = '';
    }
  }

  start();
})();
