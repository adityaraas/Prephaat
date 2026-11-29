(() => {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
  })[char]);
  const list = points => '<ul>' + points.map(point => '<li>' + escape(point) + '</li>').join('') + '</ul>';
  const dateFormat = new Intl.DateTimeFormat('en-IN', {day:'numeric', month:'short', year:'numeric', timeZone:'Asia/Kolkata'});
  const paperColors = {GS1:'gs1',GS2:'gs2',GS3:'gs3',GS4:'gs4',Prelims:'prelims',Essay:'essay'};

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
    return '<article class="public-brief"><div class="public-brief-meta"><time datetime="' + brief.published + '">' + date +
      '</time><span>' + escape(brief.source) + '</span><span class="ca-paper-chip ' + (paperColors[brief.gsPaper]||'prelims') + '">' + escape(brief.gsPaper) + '</span></div><h3><a href="/current-affairs/' + brief.published + '">' + escape(brief.title) + '</a></h3><p class="public-brief-summary">' + escape(brief.short) +
      '</p><details><summary>Read full brief</summary>' + sections.map(([heading, body]) =>
      '<section><h4>' + heading + '</h4>' + body + '</section>').join('') +
      '<p><a href="' + escape(brief.url) + '" target="_blank" rel="noopener noreferrer">' + escape(brief.source) +
      ' source report</a></p></details><p class="public-brief-why"><strong>Why it matters for UPSC:</strong> ' + escape(brief.whyMatters) + '</p><ul class="public-brief-keywords">' + brief.keywords.map(word=>'<li>'+escape(word)+'</li>').join('') + '</ul><button type="button" class="public-ca-save" data-ca-save="' + escape(brief.title) + '" data-ca-id="brief-' + escape(brief.published + '-' + brief.title.toLowerCase().replace(/[^a-z0-9]+/g,'-')) + '" data-ca-date="' + brief.published + '">Add to revision list</button></article>';
  }

  const allBriefs=CurrentAffairsBriefs.latest(100), briefList=document.getElementById('public-briefs');
  const paper=document.getElementById('public-ca-paper'), subject=document.getElementById('public-ca-subject'), from=document.getElementById('public-ca-from'), to=document.getElementById('public-ca-to'), search=document.getElementById('public-ca-search');
  [...new Set(allBriefs.map(item=>item.subject))].sort().forEach(value=>subject.add(new Option(value,value)));
  function showBriefs(){const q=search.value.trim().toLowerCase();const matched=allBriefs.filter(item=>(!paper.value||item.gsPaper===paper.value)&&(!subject.value||item.subject===subject.value)&&(!from.value||item.published>=from.value)&&(!to.value||item.published<=to.value)&&(!q||[item.title,item.short,item.subject,item.source,...item.keywords].join(' ').toLowerCase().includes(q)));briefList.innerHTML=matched.slice(0,3).map(renderBrief).join('')||'<p class="public-ca-empty">No current affairs match those filters.</p>';}
  [paper,subject,from,to,search].forEach(control=>control.addEventListener(control===search?'input':'change',showBriefs));showBriefs();
  briefList.addEventListener('click',async event=>{const button=event.target.closest('[data-ca-save]');if(!button)return;const prompt=document.createElement('p');prompt.className='public-ca-prompt';try{const response=await fetch('/api/me');if(!response.ok){prompt.innerHTML='Sign in or <a href="/signup">create an account</a> to save this story to your revision list.';button.after(prompt);return;}const {account}=await response.json();const key='prephaat-preparation-'+String(account.id).replace(/[^a-zA-Z0-9_-]/g,'')+'-v1';const state=JSON.parse(localStorage.getItem(key)||'{}');state.revision=Array.isArray(state.revision)?state.revision:[];if(state.revision.some(item=>item.id===button.dataset.caId)){button.textContent='Already in revision list';return;}state.revision.push({id:button.dataset.caId,title:button.dataset.caSave,url:'/current-affairs/'+button.dataset.caDate,due:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date()),round:0});localStorage.setItem(key,JSON.stringify(state));button.textContent='Added to revision list';}catch{prompt.innerHTML='Sign in or <a href="/signup">create an account</a> to save this story to your revision list.';button.after(prompt);}});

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
