const PerformanceScreen = (() => {
  const $ = id => document.getElementById(id);
  const {esc, labels} = StudyData;
  const dateFormat = new Intl.DateTimeFormat('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
  const date = value => dateFormat.format(new Date(value));
  const percent = value => value === null ? 'No attempts' : Math.round(value) + '%';
  const duration = ms => ms === null ? 'Not recorded' : [
    Math.floor(ms / 60000), Math.floor(ms / 1000) % 60,
  ].map(value => String(value).padStart(2, '0')).join(':');
  const empty = message => '<p class="empty-state">' + esc(message) + '</p>';
  const subjectLabel = subject => labels[subject] || subject;
  const tablePlaceholder = '<details class="table-details"><summary>View data table</summary></details>';

  function loadTable(details, headers, getRows) {
    details.addEventListener('toggle', function showTable() {
      if (!details.open) return;
      const headings = headers.map(heading => '<th scope="col">' + esc(heading) + '</th>').join('');
      const rows = getRows().map(row => '<tr>' + row.map((cell, index) => index
        ? '<td>' + esc(cell) + '</td>'
        : '<th scope="row">' + esc(cell) + '</th>').join('') + '</tr>').join('');
      details.insertAdjacentHTML('beforeend', '<div class="table-scroll" tabindex="0"><table><thead><tr>' + headings +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>');
      details.removeEventListener('toggle', showTable);
    });
  }

  function trend(mocks) {
    if (!mocks.length) return empty('Complete a full mock to see your score trend.');
    const values = mocks.map(mock => mock.score / mock.maxScore * 100);
    const min = values.reduce((lowest, value) => Math.min(lowest, value), 0);
    const points = values.map((value, index) => ({
      x: mocks.length === 1 ? 245 : 52 + index * 388 / (mocks.length - 1),
      y: 180 - (value - min) / (100 - min) * 150,
    }));
    const line = points.map(point => point.x.toFixed(2) + ',' + point.y.toFixed(2)).join(' ');
    const markerStep = Math.ceil(points.length / 48);
    const markers = points.map((point, index) => {
      if (index % markerStep && index !== points.length - 1) return '';
      const mock = mocks[index];
      return '<circle cx="' + point.x + '" cy="' + point.y + '" r="4"><title>' +
        esc(mock.title + ' · ' + mock.score.toFixed(1) + ' / ' + mock.maxScore + ' · ' + date(mock.date)) + '</title></circle>';
    }).join('');
    const lastLabel = mocks.length > 1 ? '<text x="440" y="208" text-anchor="end">' + date(mocks.at(-1).date) + '</text>' : '';
    return '<svg class="score-chart" viewBox="0 0 460 222" role="img" aria-label="Full mock score trend for ' +
      mocks.length + ' saved attempts. See the data table for every score.">' +
      '<path class="gridline" d="M52 30H440 M52 105H440 M52 180H440"/><path class="axis" d="M52 20V180H440" fill="none"/>' +
      '<text x="6" y="34">100%</text><text x="6" y="109">' + Math.round((100 + min) / 2) +
      '%</text><text x="6" y="184">' + Math.round(min) + '%</text>' +
      '<polyline class="trend-line" points="' + line + '" fill="none"/>' + markers +
      '<text x="52" y="208">' + date(mocks[0].date) + '</text>' + lastLabel + '</svg>' + tablePlaceholder;
  }

  function accuracyChart(subjects) {
    if (!subjects.length) return empty('Take a practice test to see your accuracy.');
    return subjects.map(item => '<div class="accuracy-row"><span>' + esc(subjectLabel(item.subject)) +
      '</span><span class="track" aria-hidden="true"><span style="width:' + (item.accuracy ?? 0) +
      '%"></span></span><output>' + percent(item.accuracy) + '</output></div>').join('') + tablePlaceholder;
  }

  function result(question) {
    return question.chosen < 0 ? 'Skipped' : question.ok ? 'Correct' : 'Incorrect';
  }

  function timingChart(timings) {
    if (!timings.length) return empty('Complete a new practice test to see your active time per question.');
    const maxTime = timings.reduce((max, question) => Math.max(max, question.milliseconds), 1);
    return '<div class="time-chart" tabindex="0" role="img" aria-label="Active time for ' + timings.length +
      ' questions. See the data table for question text and results.">' + timings.map((question, index) =>
      '<div class="question-column"><span class="time-value">' + duration(question.milliseconds) +
      '</span><span class="time-bar ' + result(question).toLowerCase() + '" style="height:' +
      Math.max(2, question.milliseconds / maxTime * 125) + 'px"></span><span class="q-label">' +
      (index + 1) + '</span></div>').join('') + '</div>' +
      '<ul class="timing-legend"><li>Correct</li><li>Incorrect</li><li>Skipped</li></ul>' + tablePlaceholder;
  }

  function weakTopics(topics, attempted) {
    const list = topics.length ? '<ol class="weak-list">' + topics.map(topic =>
      '<li class="weak-item"><div><p class="weak-topic">' + esc(topic.topic) + '</p><p class="weak-meta">' +
      esc(subjectLabel(topic.subject)) + ' · ' + percent(topic.accuracy) + ' · ' + topic.attempted +
      ' attempted · ' + topic.skipped + ' skipped</p></div><a class="button" href="' +
      esc(StudyData.practiceUrl(topic.subject)) + '" aria-label="Practise ' + esc(topic.topic) +
      ' subject questions">Practice &rarr;</a></li>').join('') + '</ol>' :
      empty(attempted ? 'No incorrect topics in this selection.' : 'Complete a test to identify weak topics.');
    return list + '<a class="syllabus-link" href="/home#preparation/mistakes">Open mistake notebook &rarr;</a>';
  }

  function render(data) {
    const metrics = document.querySelectorAll('.metric-value');
    const notes = document.querySelectorAll('.metric-note');
    const latestMock = data.mocks.at(-1);
    metrics[0].textContent = percent(data.accuracy);
    metrics[1].textContent = latestMock ? latestMock.score.toFixed(1) + ' / ' + latestMock.maxScore : 'No mocks yet';
    metrics[2].textContent = duration(data.averageTimeMs);
    notes[0].textContent = data.correct + ' correct / ' + data.attempted + ' attempted';
    notes[1].textContent = latestMock ? latestMock.title + ' · ' + date(latestMock.date) : 'Start a full mock from Practice';
    notes[2].textContent = data.timedQuestions + ' questions with recorded active time';
    $('view-status').textContent = data.totalAttempts + ' saved Prelims attempts. ' + data.scope;

    const cards = [
      ['Accuracy by subject', 'Correct answers as a share of attempted questions.', accuracyChart(data.subjects)],
      ['Score trend across mocks', 'Full mock scores for the selected period, across all subjects.', trend(data.mocks)],
      ['Time per question', 'Active time in your latest timed attempt. Scroll to see more questions.', timingChart(data.timings)],
      ['Weak topics', 'Lowest accuracy first, then most questions attempted.', weakTopics(data.weakTopics.slice(0, 10), data.attempted)],
    ];
    const grid = document.querySelector('.chart-grid');
    grid.innerHTML = cards.map(([title, subtitle, content]) =>
      '<section class="card chart-card"><h2>' + title + '</h2><p class="chart-subtitle">' + subtitle +
      '</p>' + content + '</section>').join('');
    const tables = [
      [['Subject', 'Correct', 'Attempted', 'Skipped', 'Accuracy'], () => data.subjects.map(item =>
        [subjectLabel(item.subject), item.correct, item.attempted, item.skipped, percent(item.accuracy)])],
      [['Mock', 'Date', 'Score', 'Maximum'], () => data.mocks.map(mock =>
        [mock.title, date(mock.date), mock.score.toFixed(1), mock.maxScore])],
      [['Question', 'Time', 'Result'], () => data.timings.map(question =>
        [question.prompt, duration(question.milliseconds), result(question)])],
    ];
    grid.querySelectorAll('.chart-card').forEach((card, index) => {
      const details = card.querySelector('.table-details');
      if (details) loadTable(details, ...tables[index]);
    });
    document.querySelector('.footer span:last-child').textContent = 'Updated ' + new Date().toLocaleString('en-IN');
  }

  function renderRecommendation(catalog, focus) {
    const next = document.querySelector('.next-card');
    const completed = StudyData.completed(catalog.accountId);
    const material = StudyData.recommendation(catalog.items, focus?.subject || 'history', focus?.topic || '', completed);
    if (!material) {
      next.innerHTML = empty('No study material is available yet.');
      return;
    }
    const tracked = new Set(catalog.items.map(item => item.progress).filter(Boolean));
    const finished = [...tracked].filter(id => completed.has(id)).length;
    const reason = focus ? esc(focus.topic) + ' has ' + percent(focus.accuracy) + ' accuracy across ' +
      focus.attempted + ' attempted questions. Start with this ' + esc(material.kind.toLowerCase()) + '.' :
      'Continue with a foundation lesson. Complete a practice test for recommendations based on your results.';
    next.innerHTML = '<div><h2>What to study next</h2><h3>' + esc(material.title) + '</h3><p>' + reason +
      '</p><p>' + esc(material.source) + '</p><p>' + finished + ' of ' + tracked.size +
      ' tracked lessons and chapters completed on this browser.</p></div><div class="next-actions">' +
      '<a class="button primary" href="' + esc(material.url) + '">Read study material &rarr;</a>' +
      '<a class="button" href="' + esc(StudyData.practiceUrl(material.subject)) + '">Practice ' +
      esc(subjectLabel(material.subject)) + '</a></div>';
  }

  let request = 0;
  async function refresh() {
    const token = ++request;
    const button = $('filters').querySelector('button');
    const results = $('results');
    const next = document.querySelector('.next-card');
    button.disabled = true;
    results.setAttribute('aria-busy', 'true');
    $('view-status').textContent = 'Loading your saved results…';
    next.innerHTML = '<p>Loading your study recommendation…</p>';
    try {
      const params = new URLSearchParams({
        subject: $('exam').value,
        days: $('period').value === 'all' ? '0' : $('period').value,
      });
      const response = await fetch('/api/quiz/performance?' + params, {signal: AbortSignal.timeout(20000)});
      if (!response.ok) {
        throw Error(response.status === 401 ? 'Sign in to see your saved performance.' : 'Could not load performance. Try Apply again.');
      }
      const data = await response.json();
      if (token !== request) return;
      render(data);
      StudyData.load().then(catalog => {
        if (token === request) renderRecommendation(catalog, data.weakTopics[0]);
      }).catch(() => {
        if (token === request) next.innerHTML = empty('Study recommendations are temporarily unavailable.');
      });
    } catch (error) {
      if (token !== request) return;
      $('view-status').textContent = error.message === 'Sign in to see your saved performance.'
        ? error.message : 'Could not load performance. Try Apply again.';
      document.querySelectorAll('.metric-value').forEach(node => { node.textContent = 'Unavailable'; });
      document.querySelectorAll('.metric-note').forEach(node => { node.textContent = ''; });
      document.querySelector('.chart-grid').innerHTML = '';
      document.querySelector('.footer span:last-child').textContent = '';
      next.innerHTML = error.message === 'Sign in to see your saved performance.'
        ? '<a class="button" href="/">Sign in</a>' : empty('Apply your filters again to retry.');
    } finally {
      if (token === request) {
        button.disabled = false;
        results.setAttribute('aria-busy', 'false');
      }
    }
  }

  function init() {
    const subjects = ['history', 'geography', 'polity', 'economy', 'science', 'environment', 'ethics', 'current', 'survey', 'general'];
    $('exam').insertAdjacentHTML('beforeend', subjects.map(id =>
      '<option value="' + id + '">' + esc(labels[id]) + '</option>').join(''));
    $('filters').addEventListener('submit', event => {
      event.preventDefault();
      refresh();
    });
    refresh();
  }

  init();
  return {refresh};
})();
