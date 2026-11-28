(() => {
  const links = [
    ['today', 'Today', '/home#today'],
    ['current', 'Current affairs', '/home#current'],
    ['practice', 'Practice', '/home#quiz'],
    ['performance', 'Performance', '/performance.html'],
  ];
  const studyTools = [
    ['preparation', 'Preparation Desk'],
    ['answer-writing', 'Answer Writing', '/answer-writing.html'],
    ['prelims-2025', 'Prelims Booster 2025'],
    ['current', 'Current affairs'],
    ['editorials', 'Editorials'],
    ['mapping', 'Mapping'],
    ['quiz', 'Test yourself'],
    ['pyq', 'PYQ'],
    ['survey', 'Economic Survey'],
  ];
  const onStudyDesk = () => ['/home', '/home.html', '/study'].includes(location.pathname);
  const studyUrl = id => `${onStudyDesk() ? '' : '/home'}#${encodeURIComponent(id)}`;

  function currentSection() {
    const path = location.pathname.replace(/\/$/, '') || '/';
    if (['/performance', '/performance.html', '/analytics'].includes(path)) return 'performance';
    if (path === '/daily-digest.html') return 'current';
    if (['/answer-writing', '/answer-writing.html'].includes(path)) return 'answer-writing';
    if (['/test', '/prelims-practice.html'].includes(path)) return 'practice';
    if (path === '/crack-ias-today.html') return 'today';
    if (!['/home', '/home.html', '/study'].includes(path)) return '';
    const params = new URLSearchParams(location.search);
    if (params.has('testId') || params.has('practice')) return 'practice';
    const section = location.hash.slice(1).split('/')[0];
    if (/^day-\d+$/.test(section)) return 'history';
    if (section === 'analytics') return 'performance';
    return section.replace(/-day-\d+$/, '') || 'today';
  }

  class SiteNavigation extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>
        :host{display:block;width:100%;position:relative;z-index:20;font:500 14px/1.5 Inter,system-ui,sans-serif;color:#fff;background:#112b4e;border-bottom:1px solid #ffffff26}
        *{box-sizing:border-box}.bar{max-width:1280px;margin:auto;padding:6px 24px}
        nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
        a{display:flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;color:#eef4ff;text-decoration:none;border-radius:6px;border-bottom:3px solid transparent;white-space:nowrap}
        a:hover{background:#ffffff16}a[aria-current=page]{color:#ffdb83;background:#ffffff12;border-bottom-color:#ffdb83;font-weight:750}
        button{display:none;align-items:center;gap:10px;min-height:44px;padding:8px 12px;color:#fff;background:transparent;border:1px solid #ffffff65;border-radius:6px;font:inherit;cursor:pointer}
        svg{width:20px;height:20px}a:focus-visible,button:focus-visible{outline:3px solid #ffdb83;outline-offset:2px}
        details{position:relative}
        summary{display:flex;align-items:center;gap:8px;min-height:44px;padding:10px 16px;border-radius:6px;cursor:pointer;list-style:none}
        summary::-webkit-details-marker{display:none}
        summary::after{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}
        summary:hover,details[open] summary{background:#ffffff16}
        summary:focus-visible{outline:3px solid #ffdb83;outline-offset:2px}
        details[data-active=true] summary{color:#ffdb83}
        .study-panel{position:absolute;top:100%;left:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;width:min(440px,calc(100vw - 48px));max-height:65vh;overflow:auto;padding:12px;background:#112b4e;border:1px solid #ffffff40;border-radius:8px;box-shadow:0 12px 24px #0005}
        details:not([open]) .study-panel{display:none}
        .study-panel h2,.study-panel p{margin:6px 10px;font-size:inherit}
        .study-panel a{justify-content:flex-start;padding:8px 10px;white-space:normal}
        @media(max-width:760px){.bar{padding:8px 16px}button{display:flex}nav{display:none;flex-direction:column;align-items:stretch;gap:3px;margin-top:8px}nav[data-open=true]{display:flex}a{justify-content:flex-start;padding:10px 14px}}
        @media(max-width:760px){.study-panel{position:static;width:100%;box-shadow:none}}
        @media(max-width:380px){.study-panel{grid-template-columns:1fr}}
      </style><div class="bar"><button type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="primary-links"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>Menu</button><nav id="primary-links" aria-label="Main navigation" data-open="false">${links.map(([id, label, href]) => `<a href="${href}" data-section="${id}">${label}</a>`).join('')}<details><summary>Study Tools</summary><div class="study-panel"><section aria-labelledby="study-tools-label"><h2 id="study-tools-label">Tools</h2>${studyTools.map(([id, label, href]) => `<a href="${href ?? studyUrl(id)}" data-section="${id}">${label}</a>`).join('')}</section><section aria-labelledby="study-subjects-label"><h2 id="study-subjects-label">Subjects</h2><div id="study-subjects"></div></section></div></details></nav></div>`;
      const button = root.querySelector('button'), nav = root.querySelector('nav');
      const studyMenu = root.querySelector('details');
      const studyTrigger = studyMenu.querySelector('summary');
      const subjects = root.querySelector('#study-subjects');
      const setOpen = open => {
        if (!open) studyMenu.open = false;
        nav.dataset.open = String(open);
        button.setAttribute('aria-expanded', String(open));
        button.setAttribute('aria-label', `${open ? 'Close' : 'Open'} navigation menu`);
      };
      const update = section => {
        for (const link of nav.querySelectorAll('a')) {
          if (link.dataset.section === section || (section === 'quiz' && link.dataset.section === 'practice')) link.setAttribute('aria-current', 'page');
          else link.removeAttribute('aria-current');
        }
        studyMenu.dataset.active = String(Boolean(studyMenu.querySelector('[aria-current]')));
      };
      let subjectsLoaded = false;
      studyMenu.addEventListener('toggle', async () => {
        if (!studyMenu.open || subjectsLoaded) return;
        subjectsLoaded = true;
        subjects.innerHTML = '<p role="status">Loading subjects…</p>';
        try {
          const response = await fetch('/data/subjects.json');
          if (!response.ok) throw new Error('Could not load subjects');
          const data = await response.json();
          subjects.replaceChildren(...data.subjects.map(({ id, title }) => {
            const link = document.createElement('a');
            link.href = studyUrl(id);
            link.dataset.section = id;
            link.textContent = title;
            return link;
          }));
          update(currentSection());
        } catch {
          subjectsLoaded = false;
          subjects.innerHTML = '<p role="status">Close and reopen Study Tools to retry.</p>';
        }
      });
      button.onclick = () => setOpen(nav.dataset.open !== 'true');
      nav.addEventListener('click', event => {
        if (!event.target.closest('a')) return;
        if (nav.dataset.open === 'true') button.focus();
        else if (studyMenu.open) studyTrigger.focus();
        setOpen(false);
      });
      this.onkeydown = event => {
        if (event.key !== 'Escape') return;
        if (studyMenu.open) { studyMenu.open = false; studyTrigger.focus(); }
        else if (nav.dataset.open === 'true') { setOpen(false); button.focus(); }
      };
      this.onLocation = () => { update(currentSection()); setOpen(false); };
      this.onSection = event => {
        const section = event.detail === 'analytics' ? 'performance' : event.detail;
        update(section);
      };
      this.onOutside = event => { if (!event.composedPath().includes(this)) setOpen(false); };
      window.addEventListener('hashchange', this.onLocation);
      window.addEventListener('popstate', this.onLocation);
      window.addEventListener('site-section-change', this.onSection);
      document.addEventListener('click', this.onOutside);
      update(currentSection());
    }
    disconnectedCallback() {
      window.removeEventListener('hashchange', this.onLocation);
      window.removeEventListener('popstate', this.onLocation);
      window.removeEventListener('site-section-change', this.onSection);
      document.removeEventListener('click', this.onOutside);
    }
  }

  class AccountNavigation extends HTMLElement {
    connectedCallback() {
      const render = account => {
        const staff = account?.role === 'faculty' || account?.role === 'admin';
        this.innerHTML = `<nav class="profile-links" aria-label="Profile navigation">${staff ? '<a id="faculty-link" href="/faculty">Faculty Desk <span aria-hidden="true">↗</span></a><a href="/records">Records <span aria-hidden="true">↗</span></a>' : ''}<a href="/performance.html">Performance <span aria-hidden="true">↗</span></a><a href="/break">Break <span aria-hidden="true">↗</span></a><a href="/home">Study Desk <span aria-hidden="true">↗</span></a></nav>`;
      };
      // No privileged links are rendered until the server confirms the role.
      render(null);
      this.onAccount = event => render(event.detail);
      window.addEventListener('site-account-change', this.onAccount);
      if (this.hasAttribute('data-provided-account')) return;
      this.request = new AbortController();
      fetch('/api/me', { signal: this.request.signal })
        .then(response => response.ok ? response.json() : null)
        .then(session => { if (this.isConnected) render(session?.account); })
        .catch(() => {});
    }
    disconnectedCallback() {
      window.removeEventListener('site-account-change', this.onAccount);
      this.request?.abort();
    }
  }
  customElements.define('crack-ias-nav', SiteNavigation);
  customElements.define('crack-ias-account-nav', AccountNavigation);
})();
