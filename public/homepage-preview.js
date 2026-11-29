(() => {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
  })[char]);
  const list = points => '<ul>' + points.map(point => '<li>' + escape(point) + '</li>').join('') + '</ul>';
  const dateFormat = new Intl.DateTimeFormat('en-IN', {day:'numeric', month:'short', year:'numeric', timeZone:'Asia/Kolkata'});

  function renderBrief(brief) {
    const date = dateFormat.format(new Date(brief.published + 'T12:00:00Z'));
    const sections = [
      ['Background', '<p>' + escape(brief.background) + '</p>'],
      ['Key developments', list(brief.developments)],
      ['Significance', list(brief.importance)],
      ['Challenges', list(brief.challenges)],
      ['Way forward', list(brief.wayForward)],
      ['Prelims focus', '<dl>' + brief.facts.map(([term, meaning]) => '<dt>' + escape(term) + '</dt><dd>' + escape(meaning) + '</dd>').join('') + '</dl>'],
      ['Mains practice', '<p>' + escape(brief.mains) + ' (150 words)</p>'],
    ];
    return '<article class="public-brief"><p class="public-brief-meta"><time datetime="' + brief.published + '">' + date +
      '</time> · ' + escape(brief.paper) + '</p><h3>' + escape(brief.title) + '</h3><p>' + escape(brief.short) +
      '</p><details><summary>Read full brief</summary>' + sections.map(([heading, body]) =>
      '<section><h4>' + heading + '</h4>' + body + '</section>').join('') +
      '<p><a href="' + escape(brief.url) + '" target="_blank" rel="noopener noreferrer">' + escape(brief.source) +
      ' source report</a></p></details></article>';
  }

  document.getElementById('public-briefs').innerHTML = CurrentAffairsBriefs.latest(3).map(renderBrief).join('');

  const form = document.getElementById('sample-quiz');
  const questions = document.getElementById('sample-questions');
  const score = document.getElementById('sample-result');
  const signup = document.getElementById('sample-signup');
  const submit = form.querySelector('[type="submit"]');
  const reset = form.querySelector('[type="reset"]');
  const pendingKey = 'crack-ias-pending-sample-v1';
  let answers;

  signup.addEventListener('click', () => {
    try { sessionStorage.setItem(pendingKey, JSON.stringify(answers)); } catch {}
  });

  function renderQuestion(question, index) {
    return '<fieldset><legend>' + (index + 1) + '. ' + escape(question.prompt) + '</legend>' +
      question.options.map((option, choice) => '<label><input type="radio" name="' + escape(question.id) +
      '" value="' + choice + '" required> <span>' + escape(option) + '</span></label>').join('') +
      '<p class="sample-explanation" data-explanation="' + escape(question.id) + '" hidden></p></fieldset>';
  }

  function grade(data) {
    const choices = new FormData(form);
    answers = Object.fromEntries(data.questions.map(question => [question.id, Number(choices.get(question.id))]));
    const feedback = questions.querySelectorAll('[data-explanation]');
    let correct = 0;
    data.questions.forEach((question, index) => {
      const isCorrect = answers[question.id] === question.answer;
      if (isCorrect) correct++;
      feedback[index].textContent = (isCorrect ? 'Correct. ' : 'Correct answer: ' + question.options[question.answer] + '. ') + question.explain;
      feedback[index].hidden = false;
    });
    questions.querySelectorAll('input').forEach(input => { input.disabled = true; });
    submit.hidden = true;
    reset.hidden = false;
    signup.hidden = false;
    score.textContent = correct + ' out of ' + data.questions.length + ' correct.';
  }

  async function resumeSave(data) {
    const url = new URL(location.href);
    if (!url.searchParams.has('save-sample')) return;
    url.searchParams.delete('save-sample');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem(pendingKey) || 'null'); } catch {}
    if (!pending || !data.questions.every(q => Number.isInteger(pending[q.id]) && pending[q.id] >= 0 && pending[q.id] < q.options.length)) {
      score.textContent = 'The sample answers could not be restored. You can take the quiz again.';
      return;
    }
    for (const question of data.questions) form.elements.namedItem(question.id).value = String(pending[question.id]);
    grade(data);
    signup.hidden = true;
    try {
      const response = await fetch('/api/quiz', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({testId:'sample-prelims', answers}),
      });
      if (!response.ok) throw Error('Save failed');
      try { sessionStorage.removeItem(pendingKey); } catch {}
      score.textContent += ' Saved to your account.';
    } catch {
      score.textContent += ' Your score could not be saved.';
    }
  }

  fetch('/data/sample-prelims.json').then(response => {
    if (!response.ok) throw Error('Sample unavailable');
    return response.json();
  }).then(data => {
    questions.innerHTML = data.questions.map(renderQuestion).join('');
    submit.disabled = false;
    form.addEventListener('submit', event => {
      event.preventDefault();
      grade(data);
      score.focus();
    });
    form.addEventListener('reset', () => {
      questions.querySelectorAll('input').forEach(input => { input.disabled = false; });
      questions.querySelectorAll('[data-explanation]').forEach(feedback => { feedback.hidden = true; });
      submit.hidden = false;
      reset.hidden = true;
      signup.hidden = true;
      score.textContent = '';
      answers = undefined;
    });
    return resumeSave(data);
  }).catch(() => {
    questions.textContent = 'The sample quiz could not load. Reload the page to try again.';
  });
})();
