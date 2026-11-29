(() => {
  const page = document.querySelector('[data-mains]');
  const byId = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const dateLabel = date => dateFormat.format(new Date(date));
  const countWords = value => value.trim() ? value.trim().split(/\s+/u).length : 0;

  function renderOutline(outline) {
    return `<dl class="mains-outline">
      <dt>Introduction</dt><dd>${escape(outline.intro)}</dd>
      <dt>Body points</dt><dd><ul>${outline.body.map(point => '<li>' + escape(point) + '</li>').join('')}</ul></dd>
      <dt>Conclusion</dt><dd>${escape(outline.conclusion)}</dd>
    </dl>`;
  }

  async function json(response) {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Please try again.');
    return data;
  }

  async function setupDaily() {
    const loading = byId('mains-loading');
    let data;
    try {
      data = await json(await fetch('/api/mains/daily'));
    } catch {
      loading.textContent = 'Today’s question could not load. Refresh the page to try again.';
      return;
    }
    const { question, signedIn, feedbackEnabled } = data;
    const form = byId('mains-form');
    const editor = byId('mains-answer');
    const count = byId('mains-count');
    const timer = byId('mains-timer');
    const start = byId('mains-start');
    const timerStatus = byId('timer-status');
    const submit = byId('mains-submit');
    const submitStatus = byId('mains-submit-status');
    let timerEnd;
    let interval;
    let submissionId;
    let submittedText;
    let savedId;

    byId('mains-date').textContent = dateLabel(question.date + 'T12:00:00Z');
    byId('mains-tags').innerHTML = [question.paper, question.topic].map(tag => '<li>' + escape(tag) + '</li>').join('');
    byId('mains-question').textContent = question.prompt;
    byId('mains-meta').textContent = `${question.marks} marks · ${question.wordLimit} words · ${question.minutes} minutes`;

    function updateCount() {
      const words = countWords(editor.value);
      count.value = `${words} / ${question.wordLimit} words`;
      count.classList.toggle('over-limit', words > question.wordLimit);
    }

    function updateTimer() {
      const seconds = timerEnd === undefined ? question.minutes * 60 : Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));
      timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
      if (seconds === 0) {
        clearInterval(interval);
        timerStatus.textContent = 'Time is up. Submit when you’re ready.';
      }
    }

    function startTimer() {
      timerEnd = Date.now() + question.minutes * 60_000;
      start.hidden = true;
      timerStatus.textContent = 'Timer started.';
      interval = setInterval(updateTimer, 250);
      updateTimer();
    }

    start.addEventListener('click', () => { startTimer(); editor.focus(); });
    editor.addEventListener('input', () => {
      updateCount();
      if (timerEnd === undefined && editor.value.trim()) startTimer();
    });
    document.addEventListener('visibilitychange', () => { if (interval && !savedId && !editor.readOnly) updateTimer(); });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const answer = editor.value.trim();
      if (!answer) {
        submitStatus.textContent = 'Write an answer before submitting.';
        editor.focus();
        return;
      }
      submit.disabled = true;
      editor.readOnly = true;
      submitStatus.textContent = 'Submitting…';
      try {
        if (answer !== submittedText) {
          submissionId = crypto.randomUUID();
          submittedText = answer;
        }
        const result = await json(await fetch('/api/mains/answers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: submissionId, date: question.date, answer }),
        }));
        savedId = result.id;
        clearInterval(interval);
        start.hidden = true;
        timerStatus.textContent = 'Answer submitted.';
        submit.textContent = 'Submitted';
        submitStatus.innerHTML = savedId ? 'Saved to <a href="/mains/my-answers">My answers</a>.' : 'Sign in to save future answers.';
        byId('mains-outline').innerHTML = renderOutline(result.question.outline);
        byId('mains-result').hidden = false;
        byId('mains-feedback').hidden = !feedbackEnabled || !savedId;
        byId('mains-outline-heading').focus();
      } catch (error) {
        submitStatus.textContent = error.message || 'Could not submit your answer.';
        submit.disabled = false;
        editor.readOnly = false;
      }
    });

    const reviewButton = byId('mains-review');
    reviewButton.setAttribute('aria-describedby', 'mains-provider');
    reviewButton.addEventListener('click', async () => {
      if (!savedId) return;
      const status = byId('mains-review-status');
      reviewButton.disabled = true;
      status.textContent = 'Reviewing your answer…';
      try {
        const result = await json(await fetch('/api/mains/answers/' + encodeURIComponent(savedId) + '/feedback', { method: 'POST' }));
        const over = result.wordCount - result.wordLimit;
        const adherence = `${result.wordCount} of ${result.wordLimit} words · ${over > 0 ? over + ' words over' : 'within the limit'}`;
        byId('mains-review-result').innerHTML = `<dl class="mains-outline">
          <dt>Structure</dt><dd>${escape(result.structure)}</dd>
          <dt>Keyword coverage</dt><dd>${escape(result.keywordCoverage)}</dd>
          <dt>Word-limit adherence</dt><dd>${escape(adherence)}</dd>
        </dl>`;
        status.textContent = 'Feedback ready.';
      } catch (error) {
        status.textContent = error.message;
        reviewButton.disabled = false;
      }
    });

    updateCount();
    updateTimer();
    loading.hidden = true;
    byId('mains-guest').hidden = signedIn;
    byId('mains-workspace').hidden = false;
  }

  async function setupHistory() {
    const status = byId('history-status');
    const more = byId('history-more');
    const list = byId('history-list');
    let offset = 0;

    async function loadAnswers() {
      more.disabled = true;
      status.textContent = 'Loading answers…';
      try {
        const response = await fetch('/api/mains/answers?offset=' + offset);
        if (response.status === 401) {
          byId('history-guest').hidden = false;
          list.replaceChildren();
          more.hidden = true;
          status.textContent = '';
          return;
        }
        const data = await json(response);
        list.insertAdjacentHTML('beforeend', data.answers.map(entry => `<details class="mains-panel">
          <summary>
            <span class="mains-meta">${escape(dateLabel(entry.submittedAt))} · ${escape(entry.question.paper)} · ${escape(entry.question.topic)}</span>
            <strong>${escape(entry.question.prompt)}</strong>
            <span class="mains-meta">${entry.question.marks} marks · ${entry.wordCount} / ${entry.question.wordLimit} words</span>
          </summary>
          <h3>Your answer</h3><p class="mains-saved-answer">${escape(entry.answer)}</p>
          <h3>Model answer outline</h3>${renderOutline(entry.question.outline)}
        </details>`).join(''));
        status.textContent = data.answers.length || offset ? '' : 'You haven’t saved an answer yet.';
        offset = data.nextOffset;
        more.hidden = offset === null;
      } catch {
        status.textContent = 'Saved answers could not load.';
        more.textContent = 'Try again';
        more.hidden = false;
      } finally {
        more.disabled = false;
      }
    }

    more.addEventListener('click', () => {
      more.textContent = 'Show older answers';
      loadAnswers();
    });
    await loadAnswers();
  }

  if (page?.dataset.mains === 'daily') setupDaily();
  if (page?.dataset.mains === 'history') setupHistory();
})();
