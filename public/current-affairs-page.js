(() => {
  const root = document.querySelector('[data-affairs]');
  if (!root) return;

  const preview = root.dataset.affairs === 'preview';
  const routeDate = location.pathname.match(/^\/current-affairs\/(\d{4}-\d{2}-\d{2})\/?$/)?.[1];
  const title = root.querySelector('[data-affairs-title]');
  const list = root.querySelector('[data-affairs-list]');
  const count = root.querySelector('[data-affairs-count]');
  const more = root.querySelector('[data-affairs-more]');
  const controls = root.querySelector('[data-affairs-filters]');
  const { paper, subject, from, to, query } = controls.elements;
  const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
  const dateLabel = date => dateFormat.format(new Date(date + 'T12:00:00Z'));
  const papers = new Set(['GS1', 'GS2', 'GS3', 'GS4', 'Prelims', 'Essay']);
  const subjects = { ir: 'International relations', science: 'Science and technology' };
  const subjectLabel = value => subjects[value] || value.charAt(0).toUpperCase() + value.slice(1);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const storyPath = item => '/current-affairs/' + item.published + '#' + encodeURIComponent(item.id);
  const pageSize = preview ? 3 : 24;
  let visible = pageSize;
  let issues = [];
  let digest = [];

  function renderCard(item) {
    const paperName = papers.has(item.gsPaper) ? item.gsPaper : 'Prelims';
    const heading = preview ? 'h3' : 'h2';
    return `<article class="ca-page-card" id="${escape(item.id)}">
      <div class="ca-page-card-meta">
        <time datetime="${escape(item.published)}"><a href="/current-affairs/${escape(item.published)}">${dateLabel(item.published)}</a></time>
        <span>${escape(item.source)}</span>
        <span class="ca-paper-chip ${paperName.toLowerCase()}">${paperName}</span>
      </div>
      <${heading}>${preview ? `<a href="${escape(storyPath(item))}">${escape(item.title)}</a>` : escape(item.title)}</${heading}>
      <p class="ca-page-summary">${escape(item.cardSummary)}</p>
      <p class="ca-page-why"><strong>Why it matters for UPSC:</strong> ${escape(item.whyMatters)}</p>
      <ul class="ca-page-keywords" aria-label="Revision keywords">${item.keywords.map(fact => `<li>${escape(fact)}</li>`).join('')}</ul>
      <div class="ca-page-actions">
        <a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">Read source</a>
        <button type="button" data-save="${escape(item.id)}">Add to revision list</button>
      </div>
      <p class="ca-save-status" role="status"></p>
    </article>`;
  }

  function render(append = false) {
    const search = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = paper.value || subject.value || from.value || to.value || search.length;
    const match = (preview && !filtered && digest.length ? digest : issues).filter(item => {
      if (paper.value && item.gsPaper !== paper.value) return false;
      if (subject.value && item.subject !== subject.value) return false;
      if (from.value && item.published < from.value) return false;
      if (to.value && item.published > to.value) return false;
      const text = [item.title, item.cardSummary, item.source, subjectLabel(item.subject),
        item.gsPaper, item.whyMatters, ...item.keywords].join(' ').toLowerCase();
      return search.every(word => text.includes(word));
    });
    count.textContent = match.length ? `Showing ${Math.min(visible, match.length)} of ${match.length} stories` : '';
    more.hidden = match.length <= visible;
    if (append) {
      list.insertAdjacentHTML('beforeend', match.slice(visible - pageSize, visible).map(renderCard).join(''));
      return;
    }
    const empty = from.value && to.value && from.value > to.value
      ? 'Choose an end date on or after the start date.'
      : routeDate && !issues.length ? 'There are no stories for this date.' : 'No stories match these filters.';
    list.innerHTML = match.length ? match.slice(0, visible).map(renderCard).join('')
      : `<p class="ca-page-empty">${empty}</p>`;
  }

  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-save]');
    if (!button || button.disabled) return;
    const item = issues.find(story => story.id === button.dataset.save);
    const status = button.closest('article').querySelector('.ca-save-status');
    button.disabled = true;
    try {
      const response = await fetch('/api/me', { cache: 'no-store' });
      if (response.status === 401) {
        status.innerHTML = '<a href="/signup">Create an account</a> or <a href="/login">sign in</a> to save this story.';
        return;
      }
      if (!response.ok) throw new Error('Session unavailable');
      const { account } = await response.json();
      const key = 'prephaat-preparation-' + String(account.id).replace(/[^a-zA-Z0-9_-]/g, '') + '-v1';
      const state = JSON.parse(localStorage.getItem(key) || '{}') || {};
      const revision = Array.isArray(state.revision) ? state.revision : [];
      const id = 'news:' + item.id;
      const existing = revision.find(entry => entry?.id === id ||
        (entry?.id?.startsWith('brief-') && entry.title === item.title && entry.url === '/current-affairs/' + item.published));
      if (existing) {
        existing.id = id;
        existing.url = storyPath(item);
      } else {
        const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        revision.push({ id, title: item.title, url: storyPath(item), due, round: 0 });
      }
      localStorage.setItem(key, JSON.stringify({ ...state, revision }));
      status.textContent = existing ? 'Already in your revision list.' : 'Added to your revision list.';
    } catch {
      status.textContent = 'Unable to save this story. Please try again.';
    } finally {
      button.disabled = false;
    }
  });

  controls.addEventListener('submit', event => event.preventDefault());
  controls.addEventListener('input', () => { visible = pageSize; render(); });
  more.addEventListener('click', () => { visible += pageSize; render(true); });

  async function start() {
    if (routeDate) {
      title.textContent = 'Current affairs · ' + dateLabel(routeDate);
      document.title = title.textContent + ' | Crack IAS';
      root.querySelector('[data-affairs-back]').hidden = false;
      from.value = to.value = routeDate;
    }
    try {
      const response = await fetch('/api/current-affairs/cards');
      if (!response.ok) throw new Error('Current affairs unavailable');
      const data = await response.json();
      issues = routeDate ? data.items.filter(item => item.published === routeDate) : data.items;
      if (preview) {
        const itemsById = new Map(issues.map(item => [item.id, item]));
        digest = data.digestIds.map(id => itemsById.get(id)).filter(Boolean);
      }
      const values = [...new Set(issues.map(item => item.subject))];
      values.sort((a, b) => subjectLabel(a).localeCompare(subjectLabel(b)));
      values.forEach(value => subject.add(new Option(subjectLabel(value), value)));
      controls.querySelector('fieldset').disabled = false;
      let target = '';
      try { target = decodeURIComponent(location.hash.slice(1)); } catch {}
      const index = issues.findIndex(item => item.id === target);
      if (index >= 0 && !preview) visible = Math.max(pageSize, index + 1);
      render();
      if (target) document.getElementById(target)?.scrollIntoView({ block: 'start' });
    } catch {
      list.innerHTML = '<p class="ca-page-empty">Current affairs could not load. Reload the page to try again.</p>';
    }
  }

  start();
})();
