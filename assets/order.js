/**
 * Order panel and help me order flow.
 *
 * Both are <dialog> elements opened with showModal(), which traps focus,
 * closes on Escape and returns focus to the trigger. Desktop panels sit under
 * the header; --header-bottom is set on open so they line up with it.
 *
 * Help me order steps: 1 which pie, 2 size, 3 pick up and date, 4 note,
 * 5 your order. "By the slice" skips the note step. Pick up dates follow the
 * Ordering theme settings; days whose pick up variant is sold out are full.
 */
(() => {
  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* -------------------------------------------------------------------------
   * Dialog helpers
   * ----------------------------------------------------------------------- */
  /** Bottom edge of whichever header is showing: the sticky bar or the page header. */
  function headerBottom() {
    const sticky = document.querySelector('[data-header-sticky].is-visible');
    const header = document.querySelector('[data-header]');
    const bottoms = [sticky, header].filter(Boolean).map((el) => el.getBoundingClientRect().bottom);
    return Math.max(0, ...bottoms);
  }

  function setHeaderBottom() {
    root.style.setProperty('--header-bottom', `${Math.round(headerBottom())}px`);
  }

  /** Pixels in one scale unit (--u), measured from the page. */
  function unit() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(100 * var(--u))';
    document.body.append(probe);
    const u = probe.getBoundingClientRect().width / 100;
    probe.remove();
    return u || 1;
  }

  /**
   * Desktop: sit under the header when the panel fits there; otherwise lift it
   * just enough to fit the screen (never closer than 24 to the top). The home
   * masthead is tall, so this matters there. Mobile sheets fill the screen.
   */
  function placeDialog(dialog) {
    if (window.matchMedia('(max-width: 749px)').matches) {
      dialog.style.removeProperty('--panel-top');
      return;
    }
    const u = unit();
    const below = headerBottom();
    const wanted = dialog.matches('[data-hmo], [data-cart-drawer]') ? 780 * u : dialog.scrollHeight;
    const underHeader = below + 34 * u;
    const fits = window.innerHeight - wanted - 24 * u;
    const top = Math.max(24 * u, Math.min(underHeader, fits));
    dialog.style.setProperty('--panel-top', `${Math.round(top)}px`);
  }

  function openDialog(dialog) {
    if (!dialog || dialog.open) return;
    setHeaderBottom();
    dialog.showModal();
    placeDialog(dialog);
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open) return;
    dialog.close();
  }

  function wireDialog(dialog) {
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-dialog-close]')) {
        closeDialog(dialog);
        return;
      }
      // A click on the backdrop lands on the dialog itself, outside its box.
      if (event.target === dialog) {
        const r = dialog.getBoundingClientRect();
        const inside =
          event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
        if (!inside) closeDialog(dialog);
      }
    });
  }

  /* -------------------------------------------------------------------------
   * Order panel
   * ----------------------------------------------------------------------- */
  const orderPanel = document.querySelector('[data-order-panel]');
  const hmoDialog = document.querySelector('[data-hmo]');

  if (orderPanel) wireDialog(orderPanel);

  document.addEventListener('click', (event) => {
    const orderTrigger = event.target.closest('[data-order-trigger]');
    if (orderTrigger && orderPanel) {
      event.preventDefault();
      openDialog(orderPanel);
      return;
    }

    // Help me order: explicit triggers, plus any link to /pages/order (the
    // no-JavaScript fallback that buttons in the theme editor point at).
    const hmoTrigger =
      event.target.closest('[data-help-me-order-open]') ||
      event.target.closest('a[href$="/pages/order"], a[href*="/pages/order?"], a[href*="/pages/order#"]');
    if (hmoTrigger && hmoDialog && flow) {
      event.preventDefault();
      closeDialog(orderPanel);
      const productId = Number(hmoTrigger.dataset.productId) || null;
      flow.open({ productId, format: hmoTrigger.dataset.format, method: hmoTrigger.dataset.method });
    }
  });

  /* -------------------------------------------------------------------------
   * Dates. Plain 'YYYY-MM-DD' strings, arithmetic in UTC so nothing shifts.
   * ----------------------------------------------------------------------- */
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
  const toIso = (date) => date.toISOString().slice(0, 10);
  const addDays = (iso, n) => {
    const d = toDate(iso);
    d.setUTCDate(d.getUTCDate() + n);
    return toIso(d);
  };
  const weekday = (iso) => toDate(iso).getUTCDay();

  function nowIn(timeZone) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(new Date())
        .map((p) => [p.type, p.value])
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  }

  const longDate = new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const monthName = new Intl.DateTimeFormat('en-AU', { month: 'long', timeZone: 'UTC' });
  const monthShort = new Intl.DateTimeFormat('en-AU', { month: 'short', timeZone: 'UTC' });
  const formatLong = (iso) => longDate.format(toDate(iso)).replace(',', '');
  const shortDate = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  /** "Fri 27 Nov", as the cart shows it. */
  const formatShort = (iso) => shortDate.format(toDate(iso)).replace(',', '');

  /** Parse "order from 2026-12-01 to 2026-12-20, pick up 2026-12-23 2026-12-24". */
  function parseWindows(text) {
    return (text || '')
      .split('\n')
      .map((line) => {
        const range = line.match(/from\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/i);
        const pickup = line.split(/pick\s*up/i)[1] || '';
        const dates = pickup.match(/\d{4}-\d{2}-\d{2}/g) || [];
        return range && dates.length ? { from: range[1], to: range[2], dates } : null;
      })
      .filter(Boolean);
  }

  /** Builds the rules used by the calendar. */
  function makeRules(raw, pickup) {
    const closed = new Set(raw.closed || []);
    const blackout = new Set((raw.blackout || '').split(/\s+/).filter((d) => ISO.test(d)));
    const windows = parseWindows(raw.windows);
    const cutoffMatch = (raw.cutoff || '').match(/^(\d{1,2}):(\d{2})$/);
    const cutoff = cutoffMatch ? Number(cutoffMatch[1]) * 60 + Number(cutoffMatch[2]) : null;
    // Daily caps are optional (Use daily caps); off means no day is ever full.
    const hasCaps = Boolean(raw.useCaps) && pickup && pickup.productId && Object.keys(pickup.variants || {}).length > 0;

    const isOpenDay = (iso) => !closed.has(weekday(iso)) && !blackout.has(iso);
    const delivery = raw.delivery || {};
    const deliveryDays = new Set(delivery.days || []);

    function windowDates(today) {
      const open = new Set();
      windows.forEach((w) => {
        if (today >= w.from && today <= w.to) w.dates.forEach((d) => open.add(d));
      });
      return open;
    }

    /** Earliest pick up date: lead time in open days, plus one if past the cut-off. */
    function earliest(format) {
      const now = nowIn(raw.timezone);
      let lead = format === 'slice' ? raw.sliceLeadDays : raw.leadDays;
      if (cutoff !== null && now.minutes >= cutoff) lead += 1;
      let day = now.date;
      // With no lead time, today counts if the shop is open.
      if (lead === 0) {
        while (!isOpenDay(day)) day = addDays(day, 1);
        return day;
      }
      while (lead > 0) {
        day = addDays(day, 1);
        if (isOpenDay(day)) lead -= 1;
      }
      return day;
    }

    /** First pick up date of the open pre order windows, or null when none is open. */
    function firstPreorder() {
      const today = nowIn(raw.timezone).date;
      const dates = [...windowDates(today)].filter((d) => d >= today).sort();
      return dates[0] || null;
    }

    /**
     * 'available' | 'full' | 'unavailable'. Pre order pies (options.preorder)
     * can only be picked up on the open windows' dates. Delivery
     * (options.method === 'delivery', whole pies only) is only on the
     * delivery days; lead time and cut-off are the same as pick up.
     */
    function status(iso, format, options = {}) {
      const now = nowIn(raw.timezone);
      if (options.method === 'delivery' && format !== 'slice' && !deliveryDays.has(weekday(iso))) return 'unavailable';
      const last = addDays(now.date, raw.horizonDays);
      const preorder = windowDates(now.date);
      const inWindow = preorder.has(iso);
      if (options.preorder && (!inWindow || iso < now.date)) return 'unavailable';
      if (iso > last && !inWindow) return 'unavailable';
      if (!inWindow) {
        if (iso < earliest(format) || !isOpenDay(iso)) return 'unavailable';
      } else if (iso < now.date) {
        return 'unavailable';
      }
      // The cap counts whole pies only; slices come from the counter's stock.
      if (hasCaps && format !== 'slice') {
        const v = pickup.variants[iso];
        if (!v) return 'unavailable';
        if (!v.available) return 'full';
      }
      return 'available';
    }

    return { status, earliest, firstPreorder, today: () => nowIn(raw.timezone).date, horizon: () => addDays(nowIn(raw.timezone).date, raw.horizonDays) };
  }

  /* -------------------------------------------------------------------------
   * Shared by help me order and the product page
   * ----------------------------------------------------------------------- */
  /**
   * Pick up or delivery. Delivery is whole pies only and only while the
   * Delivery theme setting is on. The choice comes from ?method=delivery (or
   * pickup) on the URL, or from an earlier choice this visit, and card links
   * to pies carry it so the product page and help me order open with it.
   */
  const METHOD_KEY = 'cakehouse-method';
  const method = {
    enabled() {
      return Boolean(sharedConfigEarly() && sharedConfigEarly().rules.delivery && sharedConfigEarly().rules.delivery.enabled);
    },
    get() {
      if (!method.enabled()) return 'pickup';
      try {
        return sessionStorage.getItem(METHOD_KEY) === 'delivery' ? 'delivery' : 'pickup';
      } catch (error) {
        return 'pickup';
      }
    },
    set(value) {
      const next = value === 'delivery' && method.enabled() ? 'delivery' : 'pickup';
      try {
        sessionStorage.setItem(METHOD_KEY, next);
      } catch (error) {
        /* private mode: the choice lasts for this page only */
      }
      decorateLinks();
      document.dispatchEvent(new CustomEvent('method:change', { detail: { method: next } }));
      return next;
    },
    /** The method a format can use: slices are pick up only. */
    forFormat(value, format) {
      return format === 'slice' ? 'pickup' : value;
    },
    label(value) {
      const st = (sharedConfigEarly() && sharedConfigEarly().strings) || {};
      return value === 'delivery' ? st.methodDelivery || 'delivery' : st.methodPickup || 'pick up';
    },
  };

  /** Pie card links keep ?method=delivery while delivery is chosen. */
  function decorateLinks() {
    const delivery = method.get() === 'delivery';
    document.querySelectorAll('.card a[href*="/products/"]').forEach((a) => {
      const url = new URL(a.getAttribute('href'), location.href);
      if (delivery) url.searchParams.set('method', 'delivery');
      else url.searchParams.delete('method');
      a.setAttribute('href', url.pathname + url.search + url.hash);
    });
  }

  function sharedConfigEarly() {
    const el = document.querySelector('[data-hmo-config]');
    if (!el) return null;
    if (!sharedConfigEarly.cache) sharedConfigEarly.cache = JSON.parse(el.textContent);
    return sharedConfigEarly.cache;
  }

  (() => {
    const fromUrl = new URLSearchParams(location.search).get('method');
    if (fromUrl === 'delivery' || fromUrl === 'pickup') method.set(fromUrl);
    else decorateLinks();
    document.addEventListener('click', (event) => {
      const link = event.target.closest('[data-method-link]');
      if (link) method.set(link.dataset.methodLink);
    });
  })();

  const configEl = document.querySelector('[data-hmo-config]');
  const sharedConfig = configEl ? sharedConfigEarly() : null;
  const fill = (template, values) => template.replace(/\[(\w+)\]/g, (_, k) => (k in values ? values[k] : ''));
  const firstOfMonth = (iso) => iso.slice(0, 8) + '01';

  /**
   * Renders one month of pick up days into a grid of buttons, plus the month
   * name and the previous/next month buttons. Days follow the rules: only
   * available days can be chosen; full days are greyed and labelled full.
   */
  function renderMonth({ grid, nameEl, prevBtn, nextBtn, month, rules, format, preorder = false, method = 'pickup', selected, strings: st, dayClass = 'hmo-day' }) {
    const prevMonth = firstOfMonth(addDays(month, -1));
    const following = firstOfMonth(addDays(month, 31));
    nameEl.textContent = monthName.format(toDate(month));
    prevBtn.textContent = monthShort.format(toDate(prevMonth));
    nextBtn.textContent = monthShort.format(toDate(following));
    prevBtn.setAttribute('aria-label', fill(st.monthPrev, { month: monthName.format(toDate(prevMonth)) }));
    nextBtn.setAttribute('aria-label', fill(st.monthNext, { month: monthName.format(toDate(following)) }));
    prevBtn.disabled = month <= firstOfMonth(rules.today());
    const lastWindow = preorder ? rules.firstPreorder() : null;
    nextBtn.disabled = following > rules.horizon() && !(lastWindow && following <= lastWindow);

    grid.textContent = '';
    const offset = (weekday(month) + 6) % 7; // Monday first
    for (let i = 0; i < offset; i += 1) grid.append(document.createElement('span'));
    let day = month;
    while (day.slice(0, 7) === month.slice(0, 7)) {
      const status = rules.status(day, format, { preorder, method });
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `${dayClass} ${dayClass}--${status}`;
      button.textContent = String(Number(day.slice(8)));
      button.dataset.date = day;
      button.disabled = status !== 'available';
      button.setAttribute('aria-pressed', String(selected === day));
      const label = status === 'available' ? st.dayAvailable : status === 'full' ? st.dayFull : st.dayUnavailable;
      button.setAttribute('aria-label', `${formatLong(day)}, ${label}`);
      grid.append(button);
      day = addDays(day, 1);
    }
  }

  /**
   * Cart core. addPie() follows the cart rules: one pick up date per order
   * (resolveConflict decides when the cart already has another date), the
   * $0 pick up line counts whole pies only, and is set before the pie goes
   * in so a full day is refused first. Returns the updated cart and the date used.
   */
  function createCart(config) {
    const st = config.strings;
    async function json(url, body) {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.description || data.message || st.error);
      return data;
    }
    const isPickupLine = (item) => config.pickup.productId && item.product_id === config.pickup.productId;
    /** A whole pie line: Format property or variant option says whole pie. */
    const isWholePie = (item) => {
      if (isPickupLine(item)) return false;
      const format =
        (item.properties && item.properties.Format) ||
        (item.options_with_values || []).map((o) => o.value).join(' ') ||
        item.variant_title ||
        '';
      return format.toLowerCase().includes('whole');
    };
    const visibleCount = (cart) => cart.items.reduce((n, item) => (isPickupLine(item) ? n : n + item.quantity), 0);

    const isSliceLine = (item) => !isPickupLine(item) && !isWholePie(item);
    const deliveryOn = () => Boolean(config.rules.delivery && config.rules.delivery.enabled);
    /** Line property that holds the date: "Pick up" or "Delivery". */
    const dateKey = (how) => (how === 'delivery' ? 'Delivery' : 'Pick up');

    /**
     * One method per order. Slices are pick up only, so a cart holding any
     * slice is pick up; if delivery had been chosen, _delivery_wanted keeps
     * that so the cart can say why, and delivery comes back once the slices
     * are gone. wanted is undefined when only quantities changed.
     */
    function resolveMethod(cart, wanted, addingSlice) {
      const attrs = cart.attributes || {};
      const hasSlice = addingSlice || cart.items.some(isSliceLine);
      const earlier = attrs.Method === 'delivery' || attrs._delivery_wanted === 'yes';
      let wantsDelivery = wanted === undefined || addingSlice ? earlier : wanted === 'delivery';
      wantsDelivery = wantsDelivery && deliveryOn();
      return { how: wantsDelivery && !hasSlice ? 'delivery' : 'pickup', wantedFlag: wantsDelivery && hasSlice ? 'yes' : '' };
    }

    /** Brings every pie line's date property in line with the order's method and date. */
    async function syncLines(cart, how, date) {
      if (!date) return cart;
      const want = formatLong(date);
      const key = dateKey(how);
      const other = dateKey(how === 'delivery' ? 'pickup' : 'delivery');
      let changed = false;
      for (const item of cart.items) {
        if (isPickupLine(item)) continue;
        const props = { ...(item.properties || {}) };
        if (props[key] === want && !(other in props)) continue;
        delete props[other];
        props[key] = want;
        await json(config.routes.change, { id: item.key, quantity: item.quantity, properties: props });
        changed = true;
      }
      return changed ? json(config.routes.cartJs) : cart;
    }

    function methodAttributes(m) {
      return { Method: m.how === 'delivery' ? 'delivery' : 'pick up', _delivery_wanted: m.wantedFlag };
    }

    async function addPie({ variantId, format, date, note, quantity = 1, method: wanted = 'pickup', resolveConflict }) {
      let cart = await json(config.routes.cartJs);
      const existing = cart.attributes && (cart.attributes['Date'] || cart.attributes['Pick up date']);
      const hasPies = cart.items.some((item) => !isPickupLine(item));
      if (hasPies && existing && existing !== date && resolveConflict) {
        const existingMethod = cart.attributes.Method === 'delivery' ? 'delivery' : 'pickup';
        if ((await resolveConflict(existing, existingMethod)) === 'keep') date = existing;
      }
      const m = resolveMethod(cart, wanted, format === 'slice');

      // With daily caps off, the pick up line is left out entirely.
      const useCaps = Boolean(config.rules.useCaps);
      const pickupVariant = useCaps ? config.pickup.variants[date] : null;
      const qty = Math.max(1, Number(quantity) || 1);
      const adding = format === 'slice' ? 0 : qty;
      const wholePies = cart.items.reduce((n, item) => (isWholePie(item) ? n + item.quantity : n), 0) + adding;
      for (const item of useCaps ? cart.items : []) {
        if (!isPickupLine(item)) continue;
        const isThisDate = pickupVariant && item.variant_id === pickupVariant.id;
        if (!isThisDate) await json(config.routes.change, { id: item.key, quantity: 0 });
      }
      if (pickupVariant) {
        const line = cart.items.find((item) => item.variant_id === pickupVariant.id);
        if (line && line.quantity !== wholePies) {
          await json(config.routes.change, { id: line.key, quantity: wholePies });
        } else if (!line && wholePies > 0) {
          await json(config.routes.add, { items: [{ id: pickupVariant.id, quantity: wholePies }] });
        }
      }

      const properties = { Format: format === 'slice' ? config.formats.slice : config.formats.whole };
      properties[dateKey(m.how)] = formatLong(date);
      if (format !== 'slice' && note && note.trim()) properties.Note = note.trim();
      await json(config.routes.add, { items: [{ id: variantId, quantity: qty, properties }] });
      cart = await json(config.routes.update, { attributes: { Date: date, 'Pick up date': '', ...methodAttributes(m) } });
      // Moving the order to a new date or method: the pies already in the cart follow it.
      cart = await syncLines(cart, m.how, date);

      document.querySelectorAll('[data-cart-count]').forEach((el) => (el.textContent = String(visibleCount(cart))));
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart } }));
      return { cart, date, method: m.how };
    }

    /**
     * Sets a pie line's quantity (0 removes it), then keeps the rest of the
     * cart in step: the pick up line follows the number of whole pies (caps
     * on), the method follows the slices (delivery returns once they are
     * gone, if it was chosen), and an order with no pies left loses its date
     * and method.
     */
    async function changeLine(key, quantity) {
      await json(config.routes.change, { id: key, quantity: Math.max(0, quantity) });
      let cart = await json(config.routes.cartJs);
      const pies = cart.items.filter((item) => !isPickupLine(item));
      const wholePies = pies.reduce((n, item) => (isWholePie(item) ? n + item.quantity : n), 0);
      for (const item of cart.items) {
        if (!isPickupLine(item) || item.quantity === wholePies) continue;
        await json(config.routes.change, { id: item.key, quantity: wholePies });
      }
      const attrs = cart.attributes || {};
      if (!pies.length) {
        if (attrs.Date || attrs['Pick up date'] || attrs.Method || attrs._delivery_wanted) {
          await json(config.routes.update, { attributes: { Date: '', 'Pick up date': '', Method: '', _delivery_wanted: '' } });
        }
      } else {
        const m = resolveMethod(cart, undefined, false);
        const next = methodAttributes(m);
        if ((attrs.Method || '') !== next.Method || (attrs._delivery_wanted || '') !== next._delivery_wanted) {
          cart = await json(config.routes.update, { attributes: next });
        }
        cart = await syncLines(await json(config.routes.cartJs), m.how, (attrs.Date || attrs['Pick up date']));
      }
      cart = await json(config.routes.cartJs);
      document.querySelectorAll('[data-cart-count]').forEach((el) => (el.textContent = String(visibleCount(cart))));
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart } }));
      return cart;
    }

    const removeLine = (key) => changeLine(key, 0);

    /** After adding: open the cart drawer, or go to the cart page when there is none. */
    function showCart() {
      const opened = document.dispatchEvent(new CustomEvent('cart:open', { cancelable: true }));
      if (opened && !document.querySelector('[data-cart-drawer]')) window.location.href = config.routes.cart;
    }

    return { addPie, changeLine, removeLine, showCart, visibleCount };
  }

  /* -------------------------------------------------------------------------
   * Help me order flow
   * ----------------------------------------------------------------------- */
  const flow = hmoDialog && sharedConfig ? createFlow(hmoDialog) : null;
  if (hmoDialog) wireDialog(hmoDialog);

  function createFlow(dialog) {
    const config = sharedConfig;
    const s = config.strings;
    let rules = makeRules(config.rules, config.pickup);
    const cartApi = createCart(config);
    const $ = (sel) => dialog.querySelector(sel);
    const $$ = (sel) => [...dialog.querySelectorAll(sel)];

    const state = { step: 1, productId: null, format: null, method: method.get(), date: null, note: '', month: null, busy: false };
    /** The method in effect: slices are pick up only. */
    const how = () => method.forFormat(state.method, state.format);

    const product = () => config.products.find((p) => p.id === state.productId);
    const variantFor = (p, format) => {
      if (!p) return null;
      const match = (v, word) => (v.format || '').toLowerCase().includes(word);
      // Theme settings > Ordering > Sell by the slice: off leaves the slice size out.
      if (format === 'slice') return (config.rules.slices && p.variants.find((v) => match(v, 'slice'))) || null;
      return p.variants.find((v) => match(v, 'whole')) || (p.variants.length === 1 ? p.variants[0] : null);
    };
    const variant = () => variantFor(product(), state.format);
    const steps = () => (state.format === 'slice' ? [1, 2, 3, 5] : [1, 2, 3, 4, 5]);

    /* ---- Rendering ---- */
    function renderChrome(direction) {
      const order = steps();
      const position = order.indexOf(state.step) + 1;
      dialog.dataset.step = state.step;
      dialog.style.setProperty('--hmo-progress', position / order.length);
      $('[data-hmo-count]').textContent = fill(s.progress, { current: position, total: order.length });
      $('[data-hmo-title]').textContent = s.titles[state.step - 1];

      $$('[data-hmo-step]').forEach((panel) => {
        const active = Number(panel.dataset.hmoStep) === state.step;
        panel.hidden = !active;
        panel.classList.remove('is-entering-next', 'is-entering-back');
        if (active && direction && !reducedMotion.matches) {
          void panel.offsetWidth;
          panel.classList.add(direction === 'back' ? 'is-entering-back' : 'is-entering-next');
        }
      });

      const next = $('[data-hmo-next]');
      next.disabled =
        (state.step === 1 && !state.productId) ||
        (state.step === 2 && !variant()) ||
        (state.step === 3 && !state.date);
    }

    function renderTiles() {
      $$('.hmo-tile').forEach((tile) => {
        tile.setAttribute('aria-pressed', String(Number(tile.dataset.productId) === state.productId));
      });
    }

    function renderSizes() {
      const p = product();
      const list = $('[data-hmo-sizes]');
      list.textContent = '';
      if (!p) return;
      [
        ['whole', config.formats.whole, config.formats.wholeNote],
        ['slice', config.formats.slice, config.formats.sliceNote],
      ].forEach(([format, label, note]) => {
        const v = variantFor(p, format);
        if (!v) return;
        const pressed = state.format === format;
        const li = document.createElement('li');
        li.innerHTML = `
          <button type="button" class="hmo-size" aria-pressed="${pressed}" ${v.available ? '' : 'disabled'} data-format="${format}">
            <span class="hmo-size__text">
              <span class="hmo-size__label"></span>
              <span class="hmo-size__note"><span></span><span class="hmo-size__price-inline"></span></span>
            </span>
            <span class="hmo-size__right">
              <span class="hmo-size__price"></span>
              <span class="button ${pressed ? '' : 'button--outline'}" aria-hidden="true"></span>
            </span>
          </button>`;
        li.querySelector('.hmo-size__label').textContent = label;
        li.querySelector('.hmo-size__note > span').textContent = note;
        li.querySelector('.hmo-size__price-inline').textContent = v.price;
        li.querySelector('.hmo-size__price').textContent = v.price;
        li.querySelector('.button').textContent = pressed ? s.chosen : s.choose;
        list.append(li);
      });
    }

    function renderInfo() {
      const lead = config.rules.leadDays;
      let template =
        state.format === 'slice' ? s.sliceInfo : lead === 0 ? s.leadInfoNone : lead === 1 ? s.leadInfoOne : s.leadInfo;
      if (how() === 'delivery') template = s.deliveryInfo;
      const note = (config.rules.delivery && config.rules.delivery.note) || '';
      $('[data-hmo-info]').textContent = fill(template, { address: config.rules.address, days: lead, note, full: config.rules.useCaps ? s.fullNote : '' });
      // Pick up or delivery; slices lock to pick up.
      $$('[data-hmo-method]').forEach((b) => {
        const on = b.dataset.hmoMethod === how();
        b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('button--outline', !on);
        b.disabled = b.dataset.hmoMethod === 'delivery' && state.format === 'slice';
      });
    }

    function renderCalendar() {
      const pre = Boolean(product() && product().preorder);
      if (!state.month) state.month = firstOfMonth(state.date || (pre && rules.firstPreorder()) || rules.earliest(state.format));
      renderMonth({
        grid: $('[data-hmo-grid]'),
        nameEl: $('[data-hmo-month]'),
        prevBtn: $('[data-hmo-prev]'),
        nextBtn: $('[data-hmo-next-month]'),
        month: state.month,
        rules,
        format: state.format,
        preorder: pre,
        method: how(),
        selected: state.date,
        strings: s,
      });
    }

    function renderNote() {
      const field = $('[data-hmo-note]');
      if (field.value !== state.note) field.value = state.note;
      $('[data-hmo-note-count]').textContent = String(field.value.length);
    }

    function renderReview() {
      const p = product();
      const v = variant();
      if (!p || !v) return;
      const sizeLabel = state.format === 'slice' ? config.formats.slice : config.formats.whole;
      $('[data-hmo-review="pie"]').textContent = fill(s.pieSize, { pie: p.title, size: sizeLabel.toLowerCase() });
      // The method with the date, e.g. "delivery, Fri 27 Nov"; delivery adds the note and the fee line.
      const dateCell = $('[data-hmo-review="date"]');
      dateCell.textContent = state.date ? `${method.label(how())}, ${formatShort(state.date)}` : '';
      if (state.date && how() === 'pickup') {
        const where = document.createElement('span');
        where.className = 'hmo-review__where';
        where.textContent = `, ${config.rules.address.split(',')[0]}`;
        dateCell.append(where);
      }
      $('[data-hmo-review="delivery"]').hidden = how() !== 'delivery';
      $('[data-hmo-review="note"]').textContent = state.note || s.noNote;
      $$('[data-hmo-review="total"]').forEach((el) => (el.textContent = v.price));
      const image = $('[data-hmo-review-image]');
      if (p.image) {
        image.src = p.image;
        image.hidden = false;
      } else {
        image.hidden = true;
      }
      const slice = state.format === 'slice';
      $('[data-hmo-review-note-row]').hidden = slice;
      $('.hmo-review__note-rule').hidden = slice;
      $('[data-hmo-conflict]').hidden = true;
    }

    function render(direction) {
      if (state.step === 1) renderTiles();
      if (state.step === 2) renderSizes();
      if (state.step === 3) {
        renderInfo();
        renderCalendar();
      }
      if (state.step === 4) renderNote();
      if (state.step === 5) renderReview();
      renderChrome(direction);
    }

    function go(step, direction) {
      state.step = step;
      render(direction);
      $('[data-hmo-title]').focus({ preventScroll: true });
    }

    function nextStep() {
      const order = steps();
      const i = order.indexOf(state.step);
      if (i < order.length - 1) go(order[i + 1], 'next');
    }

    function prevStep() {
      const order = steps();
      const i = order.indexOf(state.step);
      if (i > 0) go(order[i - 1], 'back');
      else closeDialog(dialog);
    }

    function announce(message) {
      const status = $('[data-hmo-status]');
      status.textContent = '';
      requestAnimationFrame(() => (status.textContent = message));
    }

    /* ---- Cart ---- */
    function askConflict(existing, existingMethod) {
      return new Promise((resolve) => {
        const box = $('[data-hmo-conflict]');
        // The cart's method in the wording: "set for delivery on Fri 27 Nov".
        $('[data-hmo-conflict-text]').textContent = fill(s.conflict, { method: method.label(existingMethod), date: formatShort(existing) });
        box.hidden = false;
        box.querySelector('[data-hmo-conflict="use"]').focus();
        const onClick = (event) => {
          const choice = event.target.closest('[data-hmo-conflict]');
          if (!choice) return;
          box.removeEventListener('click', onClick);
          box.hidden = true;
          resolve(choice.dataset.hmoConflict);
        };
        box.addEventListener('click', onClick);
      });
    }

    async function addToCart(mode) {
      if (state.busy) return;
      const v = variant();
      if (!v || !state.date) return;
      state.busy = true;
      dialog.setAttribute('aria-busy', 'true');
      try {
        const result = await cartApi.addPie({
          variantId: v.id,
          format: state.format,
          date: state.date,
          note: state.note,
          method: how(),
          resolveConflict: askConflict,
        });
        state.date = result.date;
        if (mode === 'another') {
          state.productId = null;
          state.format = null;
          state.note = '';
          go(1, 'back');
          announce(s.addedAnother);
        } else {
          announce(s.added);
          closeDialog(dialog);
          cartApi.showCart();
        }
      } catch (error) {
        announce(error.message || s.error);
        $('[data-hmo-status]').classList.remove('visually-hidden');
      } finally {
        state.busy = false;
        dialog.removeAttribute('aria-busy');
      }
    }

    /* ---- Events ---- */
    dialog.addEventListener('click', (event) => {
      const tile = event.target.closest('.hmo-tile');
      if (tile) {
        state.productId = Number(tile.dataset.productId);
        const p = product();
        if (!variantFor(p, state.format)) state.format = null;
        if (!state.format) {
          if (variantFor(p, 'whole')) state.format = 'whole';
          else if (variantFor(p, 'slice')) state.format = 'slice';
        }
        render();
        return;
      }
      const size = event.target.closest('.hmo-size');
      if (size) {
        state.format = size.dataset.format;
        state.month = null;
        if (state.date && rules.status(state.date, state.format, { method: how() }) !== 'available') state.date = null;
        render();
        return;
      }
      const methodButton = event.target.closest('[data-hmo-method]');
      if (methodButton && !methodButton.disabled) {
        state.method = method.set(methodButton.dataset.hmoMethod);
        if (state.date && rules.status(state.date, state.format, { method: how() }) !== 'available') state.date = null;
        render();
        return;
      }
      const day = event.target.closest('.hmo-day');
      if (day && !day.disabled) {
        state.date = day.dataset.date;
        render();
        return;
      }
      if (event.target.closest('[data-hmo-prev]')) {
        state.month = firstOfMonth(addDays(state.month, -1));
        renderCalendar();
        return;
      }
      if (event.target.closest('[data-hmo-next-month]')) {
        state.month = firstOfMonth(addDays(state.month, 31));
        renderCalendar();
        return;
      }
      if (event.target.closest('[data-hmo-next]')) return nextStep();
      if (event.target.closest('[data-hmo-back]')) return prevStep();
      if (event.target.closest('[data-hmo-skip]')) {
        state.note = '';
        return go(5, 'next');
      }
      const goto = event.target.closest('[data-hmo-goto]');
      if (goto) return go(Number(goto.dataset.hmoGoto), 'back');
      const add = event.target.closest('[data-hmo-add]');
      if (add) addToCart(add.dataset.hmoAdd);
    });

    $('[data-hmo-note]').addEventListener('input', (event) => {
      state.note = event.target.value;
      $('[data-hmo-note-count]').textContent = String(state.note.length);
    });

    render();

    return {
      open(options = {}) {
        if (state.step === 5) state.step = 1;
        state.method = options.method || method.get();
        if (state.date && rules.status(state.date, state.format, { method: how() }) !== 'available') state.date = null;
        if (options.productId && config.products.some((p) => p.id === options.productId)) {
          state.productId = options.productId;
          state.format = options.format && variantFor(product(), options.format) ? options.format : variantFor(product(), 'whole') ? 'whole' : 'slice';
          state.step = 1;
        }
        render();
        openDialog(dialog);
        $('[data-hmo-title]').focus({ preventScroll: true });
      },
      /** For previews only: swap in sample products and pick up days. */
      _preview(sample) {
        Object.assign(config, sample);
        rules = makeRules(config.rules, config.pickup);
        render();
      },
    };
  }

  window.Cakehouse = Object.assign(window.Cakehouse || {}, {
    helpMeOrder: flow,
    order: sharedConfig
      ? { config: sharedConfig, makeRules, renderMonth, createCart, formatLong, firstOfMonth, addDays, fill, openDialog, closeDialog, wireDialog, method, formatShort }
      : null,
  });
})();
