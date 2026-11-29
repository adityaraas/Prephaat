const HistoryRevision = (() => {
  const escape = value => String(value).replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  let pending;

  function table(caption, headers, rows) {
    return `<div class="history-revision-table" role="region" aria-label="${escape(caption)}" tabindex="0">
      <table>
        <caption>${escape(caption)}</caption>
        <thead><tr>${headers.map(header => `<th scope="col">${escape(header)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(([name, ...cells]) => `<tr><th scope="row">${escape(name)}</th>${cells.map(cell => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>`;
  }

  async function mount(root, initialEra = 'modern') {
    if (!root) return;
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = '<p role="status">Loading History revision…</p>';
    try {
      pending ??= fetch('/data/history-revision.json').then(response => {
        if (!response.ok) throw new Error('History revision unavailable');
        return response.json();
      }).catch(error => { pending = undefined; throw error; });
      const data = await pending;
      root.innerHTML = `
        <div class="history-revision-controls">
          <label>Period <select data-era>${Object.entries(data).map(([id, era]) =>
            `<option value="${escape(id)}">${escape(era.title)}</option>`).join('')}</select></label>
          <label data-filter>Timeline filter <select data-kind>
            <option value="">All entries</option><option value="Act">Acts</option>
            <option value="Revolt">Revolts</option><option value="Movement">Movements</option>
          </select></label>
        </div>
        <div data-timeline></div><div data-revision-tables></div>`;
      const era = root.querySelector('[data-era]');
      const kind = root.querySelector('[data-kind]');
      const filter = root.querySelector('[data-filter]');
      const timeline = root.querySelector('[data-timeline]');
      const tables = root.querySelector('[data-revision-tables]');
      if (Object.hasOwn(data, initialEra)) era.value = initialEra;

      function renderTimeline() {
        const current = data[era.value];
        const rows = current.timeline.filter(row => !kind.value || row[1] === kind.value);
        const headers = ['Date', 'Type', 'Development', 'Outcome'];
        timeline.innerHTML = table(current.title + ' timeline', headers, rows);
      }

      function renderEra() {
        const current = data[era.value];
        filter.hidden = era.value !== 'modern';
        kind.value = '';
        renderTimeline();
        tables.innerHTML = `
          <section class="history-revision-chains">
            <h3>Cause and effect</h3>
            ${current.chains.map(chain => `<details>
              <summary>${escape(chain.title)}</summary>
              <ol>${chain.steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>
            </details>`).join('')}
          </section>
          ${table('Key personalities', ['Person', 'Role', 'Key contribution', 'Associated event or work'], current.people)}
          ${table(current.comparison.title, current.comparison.columns, current.comparison.rows)}
          <details class="history-revision-sources">
            <summary>Sources</summary>
            <ul>${current.sources.map(([label, href]) => `<li><a href="${escape(href)}">${escape(label)}</a></li>`).join('')}</ul>
          </details>`;
      }

      kind.addEventListener('change', renderTimeline);
      era.addEventListener('change', renderEra);
      renderEra();
    } catch {
      root.innerHTML = '<p role="status">History revision could not load. Refresh the page to try again.</p>';
    } finally {
      root.setAttribute('aria-busy', 'false');
    }
  }

  const subject = document.querySelector('[data-history-revision]');
  if (/^\/subjects\/history\/?$/.test(location.pathname) && subject) {
    document.querySelector('[data-history-jump]').hidden = false;
    subject.hidden = false;
    mount(subject.querySelector('[data-revision-content]'));
  }

  return { mount };
})();
