(() => {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
  })[char]);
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
