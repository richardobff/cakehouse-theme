/**
 * Sign up pop up (sections/sign-up-popup.liquid).
 *
 * Opens the dialog once after the delay set on the section. A visitor who
 * closes it does not see it again for the set number of days; a visitor who
 * signs up does not see it again. It waits while another panel is open
 * (order, cart, date picker) and tries again a few times. After the form is
 * sent from the pop up, the page reloads and the pop up opens with the
 * result. In the theme editor it opens when the section is selected.
 */
(() => {
  const dialog = document.querySelector('[data-sign-up-popup]');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const SEEN_KEY = 'cakehouse:sign-up-popup';
  const SENT_KEY = 'cakehouse:sign-up-popup-sent';
  const DAY = 86400000;
  const days = Number(dialog.dataset.days) || 30;
  const delay = (Number(dialog.dataset.delay) || 0) * 1000;

  const read = (store, key) => {
    try {
      return store.getItem(key);
    } catch (error) {
      return null;
    }
  };
  const write = (store, key, value) => {
    try {
      store.setItem(key, value);
    } catch (error) {
      /* Storage is unavailable: the pop up may show again on a later visit. */
    }
  };
  const clear = (store, key) => {
    try {
      store.removeItem(key);
    } catch (error) {
      /* Nothing to clear. */
    }
  };

  /** The stored time is when the pop up may show again. */
  const seen = () => Number(read(localStorage, SEEN_KEY)) > Date.now();
  const snooze = (forDays) => write(localStorage, SEEN_KEY, String(Date.now() + forDays * DAY));

  function open() {
    if (dialog.open) return true;
    if (document.querySelector('dialog[open]')) return false;
    dialog.showModal();
    return true;
  }

  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-dialog-close]')) {
      dialog.close();
      return;
    }
    // A click on the backdrop lands on the dialog itself, outside its box.
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      if (!inside) dialog.close();
    }
  });

  // Sending the form: remember it came from the pop up, and stop showing it.
  dialog.addEventListener('submit', () => {
    write(sessionStorage, SENT_KEY, '1');
    snooze(3650);
  });

  // Theme editor: open while the section is selected.
  if (window.Shopify && window.Shopify.designMode) {
    document.addEventListener('shopify:section:select', (event) => {
      if (event.target.contains(dialog)) open();
    });
    document.addEventListener('shopify:section:deselect', (event) => {
      if (event.target.contains(dialog) && dialog.open) dialog.close();
    });
    return;
  }

  // Back from sending the form in the pop up: show the result.
  if (read(sessionStorage, SENT_KEY) && dialog.querySelector('[data-sign-up-popup-posted]')) {
    clear(sessionStorage, SENT_KEY);
    open();
    return;
  }
  clear(sessionStorage, SENT_KEY);

  if (seen()) return;

  let tries = 0;
  function attempt() {
    if (open()) {
      snooze(days);
      return;
    }
    tries += 1;
    if (tries < 6) window.setTimeout(attempt, 10000);
  }
  window.setTimeout(attempt, delay);
})();
