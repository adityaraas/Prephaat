(() => {
  const signIn = document.getElementById('open-sign-in');
  const dialog = document.getElementById('sign-in-dialog');
  if (typeof dialog?.showModal === 'function') {
    signIn.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      dialog.showModal();
    });
    document.getElementById('close-sign-in').addEventListener('click', () => dialog.close());
    if (new URLSearchParams(location.search).has('error')) dialog.showModal();
  }

  const headlines = document.getElementById('welcome-headlines');
  const track = headlines.parentElement;

  function loopHeadlines() {
    const repeat = headlines.cloneNode(true);
    repeat.removeAttribute('id');
    repeat.setAttribute('aria-hidden', 'true');
    track.querySelector('[aria-hidden]')?.remove();
    track.append(repeat);
    track.setAttribute('data-loop', '');
  }

  loopHeadlines();
  fetch('/api/current-affairs/headlines', {signal:AbortSignal.timeout(15000)})
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (!Array.isArray(data?.items)) return;
      const rows = data.items.flatMap(item => {
        const title = item?.title;
        if (typeof title !== 'string' || !title.trim()) return [];
        const row = document.createElement('li');
        row.textContent = title;
        return [row];
      });
      if (!rows.length) return;
      headlines.replaceChildren(...rows);
      loopHeadlines();
    })
    .catch(() => {});
})();
