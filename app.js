/* Weekly Recipes viewer. Written once; reads nginx JSON autoindex listings.
 * No innerHTML anywhere: every file/folder name goes in via textContent or
 * encodeURIComponent so names cannot inject markup. */
(function () {
  'use strict';

  // ---- config -------------------------------------------------------------
  // A week folder is named "YYYY-MM-DD (<readable>)" (Monday of the week), e.g.
  // "2026-10-19 (Oct 19-25)". Legacy "<Month> <day>..." names ("Oct 19th - 25th")
  // are still accepted during the migration.
  // Keep in sync with the week-folder regexes in nginx.conf.
  var ISO_WEEK_RE = /^(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/;
  var OLD_WEEK_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/i;
  var WEEK_RE = { test: function (n) { return ISO_WEEK_RE.test(n) || OLD_WEEK_RE.test(n); } };
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var EXCLUDE = { app: 1, deals: 1, photos: 1 };
  var PHOTOS_DIR = 'Photos'; // dish photos, named by dish, e.g. "Turkey Tacos.jpg"
  var PHOTO_GROUPS = { dinners: 1, breakfasts: 1, lunches: 1, other: 1 };
  var IMAGE_RE = /\.(png|jpe?g)$/i;
  var PREVIEW_RE = /preview|overview/i;
  var GROUPS = [
    { key: 'overview', title: 'This week at a glance', test: function (n) { return PREVIEW_RE.test(n); } },
    { key: 'dinners', title: 'Dinners', test: function (n) { return /^\d+\s/.test(n); } },
    { key: 'breakfasts', title: 'Breakfasts', test: function (n) { return /^b\d+\s/i.test(n); } },
    { key: 'lunches', title: 'Lunches', test: function (n) { return /^l\d+\s/i.test(n); } },
    { key: 'other', title: 'More', test: function () { return true; } }
  ];

  var collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  var BASE = new URL('/', window.location.href); // the Recipes web root (absolute, so nested /app/... paths work)
  var APP = '/app/';
  // Clean URLs: /app/<YYYY-MM-DD> for a week, /app/<YYYY-MM-DD>/<slug> for a card
  // (slug = mon..sun, b1, l2, dinners-preview, ...). nginx serves index.html for these.
  var ROUTE_RE = /^(\d{4}-\d{2}-\d{2})(?:\/([a-z0-9-]+))?\/?$/;

  // ---- dom ------------------------------------------------------------------
  function $(id) { return document.getElementById(id); }
  var weekSel = $('week'), statusEl = $('status'), sectionsEl = $('sections');
  var viewer = $('viewer'), stage = $('stage'), vImg = $('viewer-img');
  var vCap = $('viewer-caption'), vCount = $('viewer-count');
  var btnPrev = $('viewer-prev'), btnNext = $('viewer-next'), btnClose = $('viewer-close');
  var btnWake = $('wake');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function setStatus(msg, isError) {
    statusEl.textContent = msg || '';
    statusEl.hidden = !msg;
    statusEl.classList.toggle('error', !!isError);
  }

  // ---- data -------------------------------------------------------------------
  function dirUrl(folder) {
    // Slashless folder URLs ("/Photos", "/2026-10-19%20(Oct%2019-25)"); nginx serves the JSON listing there.
    return folder ? new URL(encodeURIComponent(folder), BASE) : new URL('/?list=1', BASE);
  }
  function fileUrl(folder, name) {
    return new URL(encodeURIComponent(folder) + '/' + encodeURIComponent(name), BASE).href;
  }
  function getListing(url) {
    return fetch(url.href, { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('Unexpected listing');
        return data.filter(function (x) { return x && typeof x.name === 'string'; });
      });
  }

  // Date for sorting. ISO names carry their own year; legacy names take
  // month/day from the name and the year closest to the folder mtime.
  function weekDate(name, mtime) {
    var iso = ISO_WEEK_RE.exec(name);
    if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]).getTime();
    var m = OLD_WEEK_RE.exec(name);
    if (!m) return null;
    var mon = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3));
    var day = parseInt(m[2], 10);
    var ref = Date.parse(mtime || '');
    if (isNaN(ref)) ref = Date.now();
    var y = new Date(ref).getFullYear(), best = null;
    for (var dy = -1; dy <= 1; dy++) {
      var t = new Date(y + dy, mon, day).getTime();
      if (best === null || Math.abs(t - ref) < Math.abs(best - ref)) best = t;
    }
    return best;
  }

  // ---- dish photos (thumbnails) ----------------------------------------------
  // Tiles show the raw dish photo from Recipes/Photos; tapping still opens the card.
  // Card "3 Wed - Spaghetti.png" -> dish "Spaghetti" -> photo "Spaghetti with Meat Sauce.jpg".
  // If there is no photo (or Photos can't be listed), the tile falls back to the card.
  var photos = { list: [], promise: null };

  function normDish(s) {
    return s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function cardDish(file) {
    return file.replace(/\.[^.]+$/, '')
      .replace(/^(\d+|[bl]\d+)\s+/i, '')       // "3 " / "B1 "
      .replace(/^[a-z]+\s+-\s+/i, '');          // "Wed - " / "Breakfast - "
  }
  function loadPhotos(hasDir) {
    if (!hasDir) { photos = { list: [], promise: Promise.resolve() }; return photos.promise; }
    var p = getListing(dirUrl(PHOTOS_DIR)).then(function (items) {
      photos.list = items
        .filter(function (x) { return x.type === 'file' && IMAGE_RE.test(x.name) && x.name.charAt(0) !== '.'; })
        .map(function (x) { return { name: x.name, key: normDish(x.name.replace(/\.[^.]+$/, '')) }; });
    }).catch(function () { photos.list = []; });
    photos = { list: [], promise: p };
    return p;
  }
  // Exact dish match wins; otherwise the shortest photo name that starts with,
  // or contains, the card's dish as whole words.
  function photoFor(file) {
    var d = normDish(cardDish(file));
    if (!d) return null;
    var best = null, bestRank = 9;
    photos.list.forEach(function (ph) {
      var k = ph.key, rank = 9;
      if (k === d) rank = 0;
      else if (k.indexOf(d + ' ') === 0) rank = 1;
      else if ((' ' + k + ' ').indexOf(' ' + d + ' ') >= 0) rank = 2;
      if (rank < bestRank || (rank === bestRank && rank < 9 && (k.length < best.key.length ||
          (k.length === best.key.length && collator.compare(ph.name, best.name) < 0)))) {
        best = ph; bestRank = rank;
      }
    });
    return best ? fileUrl(PHOTOS_DIR, best.name) : null;
  }

  function loadWeeks() {
    setStatus('Loading weeks…');
    return getListing(dirUrl(null)).then(function (items) {
      loadPhotos(items.some(function (x) { return x.type === 'directory' && x.name === PHOTOS_DIR; }));
      var weeks = items
        .filter(function (x) { return x.type === 'directory' && !EXCLUDE[x.name.toLowerCase()] && WEEK_RE.test(x.name); })
        .map(function (x) {
          var mt = Date.parse(x.mtime || '');
          var date = weekDate(x.name, x.mtime);
          return { name: x.name, date: date, iso: isoDate(date), dated: ISO_WEEK_RE.test(x.name), mtime: isNaN(mt) ? 0 : mt };
        })
        .sort(function (a, b) { return (b.date - a.date) || (b.dated - a.dated) || (b.mtime - a.mtime) || collator.compare(b.name, a.name); });
      current.weeks = weeks;
      return weeks;
    });
  }

  // ---- routing --------------------------------------------------------------------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(t) {
    if (t == null || isNaN(t)) return null;
    var d = new Date(t);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function slugify(s) { return s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  // "3 Wed - Spaghetti.png" -> "wed"; "B1 Breakfast - ..." -> "b1"; "weekly-dinners-preview.jpg" -> "dinners-preview".
  function cardSlug(file) {
    var base = file.replace(/\.[^.]+$/, ''), m;
    if ((m = /^\d+\s+([a-z]+)\s+-/i.exec(base))) return slugify(m[1]);
    if ((m = /^([bl]\d+)\s/i.exec(base))) return m[1].toLowerCase();
    if (PREVIEW_RE.test(base)) return slugify(base.replace(/^weekly[-_\s]*/i, '')) || 'preview';
    return slugify(base) || 'card';
  }
  function weekByName(name) {
    var ws = current.weeks || [];
    for (var i = 0; i < ws.length; i++) if (ws[i].name === name) return ws[i];
    return null;
  }
  // Prefer a dated folder for an ISO date (sorted list already puts it first on ties).
  function weekByIso(iso) {
    var ws = current.weeks || [];
    for (var i = 0; i < ws.length; i++) if (ws[i].iso === iso) return ws[i];
    return null;
  }
  function weekLabel(w) {
    var m = /^\d{4}-\d{2}-\d{2}\s*\((.+)\)\s*$/.exec(w.name);
    if (m) return m[1];
    if (w.iso) {
      var d = new Date(w.iso + 'T12:00:00');
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    return w.name;
  }
  function defaultWeekIndex(weeks) {
    var today = Date.now();
    for (var i = 0; i < weeks.length; i++) {
      var iso = weeks[i].iso;
      if (!iso) continue;
      var p = iso.split('-');
      var start = new Date(+p[0], +p[1] - 1, +p[2]).getTime();
      if (today >= start && today < start + 7 * 86400000) return i;
    }
    return 0;
  }
  function weekPath(name) {
    var w = weekByName(name);
    return w && w.iso && weekByIso(w.iso) === w ? APP + w.iso : null;
  }
  function setUrl(path, push) {
    if (!path) return;
    try {
      if (window.location.pathname + window.location.hash === path) return;
      if (push) history.pushState({ viewer: true }, '', path); else history.replaceState(history.state, '', path);
    } catch (e) { /* ignore */ }
  }
  // What the URL asks for: { week, slug } (week = folder name), or null.
  // Accepts the clean path form and the old hash forms (#<folder name>, URL-encoded,
  // or #YYYY-MM-DD[/slug]); old forms are rewritten to the path form once resolved.
  function routeFromUrl() {
    var raw = window.location.pathname.indexOf(APP) === 0 ? window.location.pathname.slice(APP.length) : '';
    var h = window.location.hash.replace(/^#/, '');
    var m = ROUTE_RE.exec(raw), w;
    if (m) { w = weekByIso(m[1]); return w ? { week: w.name, slug: m[2] || null } : null; }
    if (!h) return null;
    try { h = decodeURIComponent(h); } catch (e) { return null; }
    if ((w = weekByName(h))) return { week: w.name, slug: null };
    if ((m = ROUTE_RE.exec(h))) { w = weekByIso(m[1]); return w ? { week: w.name, slug: m[2] || null } : null; }
    if ((m = ISO_WEEK_RE.exec(h))) { w = weekByIso(m[1] + '-' + m[2] + '-' + m[3]); return w ? { week: w.name, slug: null } : null; }
    // A renamed legacy folder ("Oct 19th - 25th" -> "2026-10-19 (Oct 19-25)"): match by date.
    w = weekByIso(isoDate(weekDate(h, null)));
    return w ? { week: w.name, slug: null } : null;
  }

  // ---- rendering ----------------------------------------------------------------
  var current = { week: null, weeks: [], images: [], token: 0 };

  function prettyName(file) {
    var base = file.replace(/\.[^.]+$/, '');
    if (PREVIEW_RE.test(base)) {
      base = base.replace(/[-_]+/g, ' ').trim();
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
    return base.replace(/^(\d+|[bl]\d+)\s+/i, '');
  }

  function renderWeek(week) {
    var token = ++current.token;
    current.week = week;
    sectionsEl.replaceChildren();
    setStatus('Loading recipes…');
    setUrl(weekPath(week) || APP + '#' + encodeURIComponent(week), false);

    return Promise.all([getListing(dirUrl(week)), photos.promise || Promise.resolve()]).then(function (res) {
      var items = res[0];
      if (token !== current.token) return -1;
      var files = items
        .filter(function (x) { return x.type === 'file' && IMAGE_RE.test(x.name) && x.name.charAt(0) !== '.'; })
        .map(function (x) { return x.name; });

      var buckets = GROUPS.map(function () { return []; });
      files.forEach(function (n) {
        for (var i = 0; i < GROUPS.length; i++) {
          if (GROUPS[i].test(n)) { buckets[i].push(n); break; }
        }
      });
      buckets.forEach(function (b, i) {
        b.sort(function (x, y) {
          if (GROUPS[i].key === 'overview') {
            var dx = /dinner/i.test(x) ? 0 : 1, dyy = /dinner/i.test(y) ? 0 : 1;
            if (dx !== dyy) return dx - dyy;
          }
          return collator.compare(x, y);
        });
      });

      current.images = [];
      var seen = {};
      var frag = document.createDocumentFragment();
      buckets.forEach(function (b, gi) {
        if (!b.length) return;
        var sec;
        if (GROUPS[gi].key === 'overview') {
          // Weekly previews sit in a native disclosure, collapsed by default.
          sec = el('details', 'section ' + GROUPS[gi].key);
          var sum = el('summary', 'section-toggle');
          sum.appendChild(el('h2', null, GROUPS[gi].title));
          sec.appendChild(sum);
        } else {
          sec = el('section', 'section ' + GROUPS[gi].key);
          sec.appendChild(el('h2', null, GROUPS[gi].title));
        }
        var grid = el('div', 'grid');
        b.forEach(function (name) {
          var idx = current.images.length;
          var slug = cardSlug(name), base = slug, k = 2;
          while (seen[slug]) slug = base + '-' + (k++);
          seen[slug] = 1;
          var item = { name: name, src: fileUrl(week, name), caption: prettyName(name), slug: slug };
          current.images.push(item);
          var tile = el('button', 'tile');
          tile.type = 'button';
          var img = el('img');
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = item.caption;
          var photo = PHOTO_GROUPS[GROUPS[gi].key] ? photoFor(name) : null;
          tile.classList.add(photo ? 'photo' : 'card');
          img.src = photo || item.src;
          img.addEventListener('error', function () {
            // Photo missing/blocked: fall back to the card. Card failing too (e.g. a
            // half-synced file): hide the tile instead of showing a broken image.
            if (tile.classList.contains('photo')) {
              tile.classList.remove('photo'); tile.classList.add('card');
              img.src = item.src;
            } else { tile.hidden = true; }
          });
          tile.appendChild(img);
          tile.appendChild(el('span', 'cap', item.caption));
          tile.addEventListener('click', function () { openViewer(idx); });
          grid.appendChild(tile);
        });
        sec.appendChild(grid);
        frag.appendChild(sec);
      });
      sectionsEl.appendChild(frag);
      setStatus(current.images.length ? '' : 'No recipe cards in this week yet.');
      return current.images.length;
    }).catch(function (err) {
      if (token !== current.token) return -1;
      setStatus('Could not load this week (' + err.message + '). Pull to refresh or tap ↻.', true);
      return 0;
    });
  }

  function populateWeeks(weeks, route) {
    var wanted = route && route.week;
    weekSel.replaceChildren();
    weeks.forEach(function (w) {
      var o = el('option', null, weekLabel(w));
      o.value = w.name;
      o.title = w.name;
      weekSel.appendChild(o);
    });
    weekSel.disabled = weeks.length === 0;
    if (!weeks.length) {
      weekSel.appendChild(el('option', null, 'No weeks yet'));
      sectionsEl.replaceChildren();
      setStatus('No week folders found yet.');
      return;
    }
    if (wanted && weeks.some(function (w) { return w.name === wanted; })) {
      weekSel.value = wanted;
      renderWeek(wanted).then(function () { if (route.slug) openSlug(route.slug, true); });
      return;
    }
    // Default: this calendar week first, then other weeks newest-first until one has cards.
    var order = [defaultWeekIndex(weeks)];
    for (var j = 0; j < weeks.length; j++) if (order.indexOf(j) < 0) order.push(j);
    (function tryOrder(k) {
      if (k >= order.length) return;
      var i = order[k];
      weekSel.value = weeks[i].name;
      renderWeek(weeks[i].name).then(function (count) {
        if (count === 0) tryOrder(k + 1);
      });
    })(0);
  }

  function openSlug(slug, push) {
    for (var i = 0; i < current.images.length; i++) {
      if (current.images[i].slug === slug) { openViewer(i, push); return true; }
    }
    return false;
  }

  var btnRefresh = $('refresh');
  function start(keepSelection) {
    var keep = keepSelection && current.week ? current.week : null;
    document.body.classList.add('refreshing');
    loadWeeks().then(function (weeks) { populateWeeks(weeks, keep ? { week: keep, slug: null } : routeFromUrl()); })
      .catch(function (err) { setStatus('Could not load the recipe folders (' + err.message + ').', true); })
      .finally(function () { document.body.classList.remove('refreshing'); });
  }

  weekSel.addEventListener('change', function () { renderWeek(weekSel.value); window.scrollTo(0, 0); });
  btnRefresh.addEventListener('click', function () { start(true); });

  // Pull down at the top of the page to refresh (matches the error hint).
  (function () {
    var ptr = { active: false, startY: 0, pulling: false };
    function scrollTop() { return window.scrollY || document.documentElement.scrollTop || 0; }
    function setPull(px) {
      document.body.style.setProperty('--ptr-offset', Math.min(px, 96) + 'px');
      document.body.classList.toggle('ptr-pulling', px > 8);
    }
    window.addEventListener('touchstart', function (e) {
      if (!viewer.hidden || e.touches.length !== 1 || scrollTop() > 2) return;
      ptr.active = true;
      ptr.startY = e.touches[0].clientY;
      ptr.pulling = false;
      document.body.classList.add('ptr-ready');
    }, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (!ptr.active || !viewer.hidden) return;
      var dy = e.touches[0].clientY - ptr.startY;
      if (dy <= 0) { setPull(0); return; }
      if (dy > 12) ptr.pulling = true;
      if (ptr.pulling) {
        setPull(dy * 0.45);
        if (dy > 10 && e.cancelable) e.preventDefault();
      }
    }, { passive: false });
    function endPull() {
      if (!ptr.active) return;
      var offset = parseFloat((document.body.style.getPropertyValue('--ptr-offset') || '0').replace('px', '')) || 0;
      ptr.active = false;
      document.body.classList.remove('ptr-ready', 'ptr-pulling');
      setPull(0);
      if (ptr.pulling && offset >= 52) start(true);
      ptr.pulling = false;
    }
    window.addEventListener('touchend', endPull);
    window.addEventListener('touchcancel', endPull);
  })();

  // ---- full-screen viewer -------------------------------------------------------------
  var idx = 0, z = { s: 1, x: 0, y: 0 };
  var pointers = new Map(), gesture = null, lastTap = 0, pushed = false;

  function applyTransform(animate) {
    vImg.style.transition = animate ? 'transform .2s ease-out' : 'none';
    vImg.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')';
  }
  function clampPan() {
    var W = stage.clientWidth, H = stage.clientHeight;
    var mx = Math.max(0, (vImg.clientWidth * z.s - W) / 2);
    var my = Math.max(0, (vImg.clientHeight * z.s - H) / 2);
    z.x = Math.min(mx, Math.max(-mx, z.x));
    z.y = Math.min(my, Math.max(-my, z.y));
  }
  function resetZoom(animate) { z = { s: 1, x: 0, y: 0 }; applyTransform(animate); }
  // Zoom to scale s keeping stage point (fx, fy) fixed.
  function zoomAt(s, fx, fy, from) {
    from = from || z;
    var cx = stage.clientWidth / 2, cy = stage.clientHeight / 2;
    s = Math.min(6, Math.max(1, s));
    var k = s / from.s;
    z = { s: s, x: (fx - cx) - k * ((fx - cx) - from.x), y: (fy - cy) - k * ((fy - cy) - from.y) };
    clampPan();
  }
  function stagePoint(e) {
    var r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function show(i) {
    if (!current.images.length) return;
    idx = Math.max(0, Math.min(current.images.length - 1, i));
    var it = current.images[idx];
    resetZoom(false);
    vImg.src = it.src;
    vImg.alt = it.caption;
    vCap.textContent = it.caption;
    vCount.textContent = (idx + 1) + ' / ' + current.images.length;
    var wp = weekPath(current.week);
    if (!viewer.hidden && wp) setUrl(wp + '/' + it.slug, false);
    btnPrev.disabled = idx === 0;
    btnNext.disabled = idx === current.images.length - 1;
    // Warm the neighbours so swiping feels instant.
    [idx - 1, idx + 1].forEach(function (j) {
      if (j >= 0 && j < current.images.length) { var p = new Image(); p.src = current.images[j].src; }
    });
  }
  // push=false when the URL already points at this card (Back/Forward).
  function openViewer(i, push) {
    if (push !== false) {
      var wp = weekPath(current.week), it = current.images[Math.max(0, Math.min(current.images.length - 1, i))];
      try { history.pushState({ viewer: true }, '', wp && it ? wp + '/' + it.slug : window.location.href); pushed = true; } catch (e) { pushed = false; }
    }
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    show(i);
    btnClose.focus();
  }
  function closeViewer(fromPop) {
    if (viewer.hidden) return;
    viewer.hidden = true;
    document.body.style.overflow = '';
    vImg.removeAttribute('src');
    pointers.clear(); gesture = null;
    if (pushed && !fromPop) { pushed = false; history.back(); }
    else if (!fromPop) setUrl(weekPath(current.week), false);
    pushed = false;
  }
  // Back/Forward: follow the URL (close the viewer, reopen a card, or switch week).
  window.addEventListener('popstate', function () {
    var r = routeFromUrl();
    if (!r || !r.slug) closeViewer(true);
    if (!r) return;
    if (r.week !== current.week) {
      weekSel.value = r.week;
      renderWeek(r.week).then(function () { if (r.slug) openSlug(r.slug, false); });
    } else if (r.slug && viewer.hidden) {
      openSlug(r.slug, false);
    }
  });
  vImg.addEventListener('error', function () {
    if (vImg.getAttribute('src')) vCap.textContent = 'Could not load this card';
  });

  btnPrev.addEventListener('click', function () { show(idx - 1); });
  btnNext.addEventListener('click', function () { show(idx + 1); });
  btnClose.addEventListener('click', function () { closeViewer(false); });
  document.addEventListener('keydown', function (e) {
    if (viewer.hidden) return;
    if (e.key === 'ArrowRight') show(idx + 1);
    else if (e.key === 'ArrowLeft') show(idx - 1);
    else if (e.key === 'Escape') closeViewer(false);
  });

  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    var p = stagePoint(e);
    zoomAt(z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p.x, p.y);
    applyTransform(false);
  }, { passive: false });

  stage.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointers.set(e.pointerId, stagePoint(e));
    var pts = Array.from(pointers.values());
    if (pts.length === 2) {
      gesture = {
        type: 'pinch', from: { s: z.s, x: z.x, y: z.y },
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
      };
    } else if (pts.length === 1) {
      gesture = { type: z.s > 1.01 ? 'pan' : 'swipe', start: pts[0], from: { s: z.s, x: z.x, y: z.y }, t: Date.now(), moved: false };
    }
  });
  stage.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, stagePoint(e));
    var pts = Array.from(pointers.values());
    if (gesture.type === 'pinch' && pts.length >= 2) {
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      zoomAt(gesture.from.s * d / gesture.dist, gesture.mid.x, gesture.mid.y, gesture.from);
      z.x += mid.x - gesture.mid.x; z.y += mid.y - gesture.mid.y; clampPan();
      applyTransform(false);
    } else if (pts.length === 1) {
      var dx = pts[0].x - gesture.start.x, dy = pts[0].y - gesture.start.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) gesture.moved = true;
      if (gesture.type === 'pan') {
        z.x = gesture.from.x + dx; z.y = gesture.from.y + dy; clampPan(); applyTransform(false);
      } else if (gesture.type === 'swipe') {
        z.x = dx; z.y = Math.max(0, dy) * 0.6; applyTransform(false);
      }
    }
  });
  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    var p = stagePoint(e);
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      if (pointers.size === 1) {
        var rest = Array.from(pointers.values())[0];
        gesture = { type: z.s > 1.01 ? 'pan' : 'swipe', start: rest, from: { s: z.s, x: z.x, y: z.y }, t: Date.now(), moved: true };
      } else { gesture = null; if (z.s < 1.01) resetZoom(true); }
      return;
    }
    if (pointers.size) return;
    var g = gesture; gesture = null;
    var dx = p.x - g.start.x, dy = p.y - g.start.y;
    if (g.type === 'swipe') {
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { show(idx + (dx < 0 ? 1 : -1)); return; }
      if (dy > 120 && Math.abs(dy) > Math.abs(dx)) { closeViewer(false); return; }
      resetZoom(true);
    }
    if (!g.moved && Date.now() - g.t < 300) {
      var now = Date.now();
      if (now - lastTap < 320) {
        lastTap = 0;
        if (z.s > 1.01) resetZoom(true); else { zoomAt(2.5, p.x, p.y); applyTransform(true); }
      } else { lastTap = now; }
    }
  }
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  window.addEventListener('resize', function () { if (!viewer.hidden) resetZoom(false); });

  // ---- keep screen awake (only where the browser allows it, i.e. HTTPS) --------------
  var wakeLock = null, wakeWanted = false;
  if ('wakeLock' in navigator && window.isSecureContext) {
    btnWake.hidden = false;
    btnWake.addEventListener('click', function () {
      wakeWanted = !wakeWanted;
      if (wakeWanted) acquireWake(); else releaseWake();
    });
    document.addEventListener('visibilitychange', function () {
      if (wakeWanted && document.visibilityState === 'visible') acquireWake();
    });
  }
  function acquireWake() {
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l; btnWake.classList.add('on'); btnWake.textContent = 'Screen stays on';
      l.addEventListener('release', function () { if (!wakeWanted) btnWake.classList.remove('on'); });
    }).catch(function () { wakeWanted = false; btnWake.classList.remove('on'); btnWake.textContent = 'Keep screen on'; });
  }
  function releaseWake() {
    if (wakeLock) wakeLock.release().catch(function () {});
    wakeLock = null; btnWake.classList.remove('on'); btnWake.textContent = 'Keep screen on';
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(function () { /* optional */ });
    });
  }

  start(false);
})();
