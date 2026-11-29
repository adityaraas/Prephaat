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

})();
