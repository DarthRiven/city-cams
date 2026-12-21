/* Winter Windows: live city cams with weather and generated Christmas music */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const body = document.body;
  const CAMS = (window.CAMS || []).map((c, i) => Object.assign({ idx: i }, c));
  const store = (k, v) => { try { localStorage.setItem('ww.' + k, JSON.stringify(v)); } catch (e) {} };
  const load = (k, d) => { try { const v = localStorage.getItem('ww.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };

  /* ---------- state ---------- */
  const bad = new Set();            // cams that failed in this visit
  let cur = -1, player = null, ytReady = false, pendingId = null;
  let watchdog = 0, tourTimer = 0, tourEnds = 0, shuffleBag = [];
  let tourSecs = load('tour', 180);
  let streak = 0;            // failures in a row; many means this device or network can't play YouTube
  const tv = () => body.classList.contains('tv');
  const kind = c => (c && c.type) || 'yt';
  const isYT = () => cur >= 0 && kind(CAMS[cur]) === 'yt';
  let altTimer = 0, hls = null, hlsLoad = null;

  /* ---------- camera picker ---------- */
  const FLAGS = {Austria:'🇦🇹',Belgium:'🇧🇪',Canada:'🇨🇦',Croatia:'🇭🇷',Czechia:'🇨🇿',Estonia:'🇪🇪',Finland:'🇫🇮',France:'🇫🇷',Germany:'🇩🇪',Greece:'🇬🇷','Hong Kong':'🇭🇰',Hungary:'🇭🇺',Ireland:'🇮🇪',Israel:'🇮🇱',Italy:'🇮🇹',Japan:'🇯🇵',Netherlands:'🇳🇱',Norway:'🇳🇴',Poland:'🇵🇱',Portugal:'🇵🇹',Romania:'🇷🇴',Slovenia:'🇸🇮','South Korea':'🇰🇷',Spain:'🇪🇸',Sweden:'🇸🇪',Switzerland:'🇨🇭',Taiwan:'🇹🇼',England:'🏴󠁧󠁢󠁥󠁮󠁧󠁿',Scotland:'🏴󠁧󠁢󠁳󠁣󠁴󠁿',Wales:'🏴󠁧󠁢󠁷󠁬󠁳󠁿',Iceland:'🇮🇸',Russia:'🇷🇺','United States':'🇺🇸'};
  const XMAS = /christ|xmas|weihnacht|advent|kerst|noël|noel|vánoč|winterdorp|natale|božić|striezel/i;
  function buildPicker() {
    const sel = $('pick');
    sel.innerHTML = '';
    const rnd = document.createElement('option');
    rnd.value = 'r'; rnd.textContent = '🎲 Surprise me (random camera)';
    sel.appendChild(rnd);
    const byCountry = {};
    CAMS.forEach(c => (byCountry[c.country] = byCountry[c.country] || []).push(c));
    Object.keys(byCountry).sort((a, b) => a.localeCompare(b)).forEach(country => {
      const g = document.createElement('optgroup');
      g.label = (FLAGS[country] ? FLAGS[country] + ' ' : '') + country.toUpperCase() + ' (' + byCountry[country].length + ')';
      byCountry[country].sort((a, b) => (a.city + a.place).localeCompare(b.city + b.place)).forEach(c => {
        const o = document.createElement('option');
        o.value = c.idx; o.textContent = (XMAS.test(c.place) ? '🎄 ' : '') + c.city + ' · ' + c.place;
        g.appendChild(o);
      });
      sel.appendChild(g);
    });
    sel.value = cur >= 0 ? String(cur) : 'r';
  }
  $('pick').addEventListener('change', e => {
    const v = e.target.value;
    if (v === 'r') randomCam(); else show(+v, true);
    e.target.blur();
  });

  /* ---------- order: shuffled bag, no repeats until all are seen ---------- */
  function randomIndex() {
    if (!shuffleBag.length) {
      shuffleBag = CAMS.map(c => c.idx).filter(i => !bad.has(i) && i !== cur);
      for (let i = shuffleBag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [shuffleBag[i], shuffleBag[j]] = [shuffleBag[j], shuffleBag[i]]; }
    }
    let i;
    do { i = shuffleBag.pop(); } while (i !== undefined && (bad.has(i) || i === cur));
    return i === undefined ? (cur >= 0 ? cur : 0) : i;
  }
  const ordered = () => CAMS.slice().sort((a, b) => (a.country + a.city + a.place).localeCompare(b.country + b.city + b.place)).map(c => c.idx);
  function step(d) {
    const o = ordered(); let p = o.indexOf(cur);
    for (let n = 0; n < o.length; n++) { p = (p + d + o.length) % o.length; if (!bad.has(o[p])) return show(o[p], true); }
  }
  // the next working camera in the list order (used when one is offline)
  function nextIndex() {
    const o = ordered(); let p = o.indexOf(cur);
    for (let n = 0; n < o.length; n++) { p = (p + 1) % o.length; if (!bad.has(o[p]) && o[p] !== cur) return o[p]; }
    return cur;
  }
  function randomCam() { show(randomIndex(), true); }
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('shuf').onclick = randomCam;

  /* ---------- YouTube player ---------- */
  window.onYouTubeIframeAPIReady = () => {
    ytReady = true;
    // Build the player frame ourselves so it always tells YouTube which site it is on.
    // YouTube refuses embeds that arrive with no referrer (error 153), which some
    // Home Screen and in-app browsers drop unless the frame asks for it.
    const ifr = document.createElement('iframe');
    ifr.id = 'player';
    ifr.title = 'Live camera';
    ifr.allow = 'autoplay; encrypted-media; picture-in-picture';
    ifr.referrerPolicy = 'strict-origin-when-cross-origin';
    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    const pv = { enablejsapi: 1, autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, iv_load_policy: 3, modestbranding: 1, disablekb: 1, fs: 0, cc_load_policy: 0, origin: location.origin, widget_referrer: location.origin + location.pathname };
    ifr.src = 'https://www.youtube-nocookie.com/embed/' + (pendingId || '') + '?' + new URLSearchParams(pv);
    $('player').replaceWith(ifr);
    player = new YT.Player('player', {
      events: {
        onReady: () => { player.mute(); if (pendingId) { player.loadVideoById(pendingId); armWatchdog(); } },
        onStateChange: onState,
        onError: e => { if (isYT()) fail('error ' + e.data); }
      }
    });
  };
  function onState(e) {
    if (!isYT()) return;
    if (e.data === 1) {            // playing
      clearTimeout(watchdog);
      streak = 0;
      hideMsg();
      $('frame').classList.remove('tap');
      $('stage').classList.remove('fade');
      // a replay rather than a live stream: skip it
      setTimeout(() => { try { const d = player.getVideoData(); if (d && d.isLive === false && isYT()) fail('not live'); } catch (x) {} }, 2500);
    } else if (e.data === 0) {     // ended: stream went offline
      fail('ended');
    } else if (e.data === 5 || e.data === -1) {
      armWatchdog();
    }
  }
  function armWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (!isYT()) return;
      let st = -9; try { st = player.getPlayerState(); } catch (x) {}
      if (st === 1) return;
      if (st === 5 || st === -1 || st === 2) {
        // autoplay was blocked (iPhone Low Power Mode, some TVs): let the user tap the video
        $('frame').classList.add('tap');
        $('stage').classList.remove('fade');
        showMsg('Tap the picture to start this camera.', 'Try another camera', randomCam);
        watchdog = setTimeout(() => { try { if (isYT() && player.getPlayerState() !== 1) fail('stuck'); } catch (x) {} }, 20000);
      } else fail('buffering');
    }, 22000);
  }
  function fail(why) {
    if (cur < 0) return;
    clearTimeout(watchdog);
    if (++streak >= 6) {
      // something is wrong on this side (network, blocker, YouTube limits): stop hopping and say so
      bad.clear(); store('bad', {});
      $('stage').classList.remove('fade');
      showMsg("YouTube isn't playing the cameras on this device or network right now.", 'Try again', () => { streak = 0; show(cur, true); });
      return;
    }
    bad.add(cur);
    try { const b = load('bad', {}); b[CAMS[cur].id] = Date.now(); store('bad', b); } catch (x) {}
    updateStat();
    showMsg('This camera is offline right now. Moving on to the next one in the list…');
    setTimeout(() => show(nextIndex(), false), 1200);
  }

  /* ---------- show a camera ---------- */
  function show(i, manual) {
    const c = CAMS[i]; if (!c) return;
    cur = i;
    $('stage').classList.add('fade');
    hideMsg();
    $('place').textContent = c.place;
    $('city').textContent = c.city + ', ' + c.country;
    $('credit').innerHTML = '';
    const a = document.createElement(kind(c) === 'yt' || c.page ? 'a' : 'span');
    if (kind(c) === 'yt') { a.href = 'https://www.youtube.com/watch?v=' + c.id; a.textContent = 'Camera: ' + (c.channel || 'YouTube') + ' on YouTube'; }
    else { if (c.page) a.href = c.page; a.textContent = (kind(c) === 'img' ? 'Live photo, refreshed every few minutes: ' : 'Live stream: ') + c.by; }
    if (a.href) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    $('credit').appendChild(a);
    $('livel').textContent = kind(c) === 'img' ? 'Live photo' : 'Live';
    $('pick').value = String(i);
    document.title = c.place + ', ' + c.city + ' · Winter Windows';
    const u = new URL(location.href); u.searchParams.set('cam', c.id);
    history.replaceState(null, '', u.pathname + u.search + location.hash);
    store('last', c.id);
    if (kind(c) !== 'yt') showAlt(c);
    else {
      clearAlt();
      if (ytReady && player && player.loadVideoById) { player.loadVideoById(c.id); player.mute(); armWatchdog(); }
      else pendingId = c.id;
    }
    weather(c);
    tick();
    resetTour();
  }

  /* ---------- cameras that are not on YouTube: live photos and direct streams ---------- */
  function clearAlt() {
    clearInterval(altTimer);
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    $('alt').innerHTML = ''; $('alt').hidden = true; $('alt').className = '';
    $('frame').classList.remove('off');
  }
  function altOK() { clearTimeout(watchdog); streak = 0; hideMsg(); $('stage').classList.remove('fade'); }
  function showAlt(c) {
    clearAlt();
    clearTimeout(watchdog); pendingId = null;
    try { if (player && player.stopVideo) player.stopVideo(); } catch (e) {}
    $('frame').classList.add('off');
    const box = $('alt'); box.hidden = false; box.className = kind(c) === 'img' ? 'photo' : '';
    const me = cur;
    if (kind(c) === 'img') {
      let first = true;
      const grab = () => {
        const im = new Image();
        im.referrerPolicy = 'no-referrer'; im.alt = c.place + ', ' + c.city; im.decoding = 'async';
        im.onload = () => {
          if (cur !== me) return;
          box.appendChild(im);
          requestAnimationFrame(() => im.classList.add('on'));
          const old = box.querySelectorAll('img');
          if (old.length > 1) setTimeout(() => { for (let k = 0; k < old.length - 1; k++) old[k].remove(); }, 1600);
          if (first) { first = false; altOK(); }
        };
        im.onerror = () => { if (first && cur === me) fail('image'); };
        im.src = c.src + (c.src.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 30000);
      };
      grab();
      altTimer = setInterval(grab, (c.every || 60) * 1000);
      watchdog = setTimeout(() => { if (first && cur === me) fail('image timeout'); }, 20000);
    } else {
      // an ipcamlive camera by its alias: its stream address changes, so ask for the current one each time,
      // and show its live photo if the stream can't be had
      const photo = () => { if (cur !== me) return; $('livel').textContent = 'Live photo'; showAlt(Object.assign({}, c, { type: 'img', src: 'https://g0.ipcamlive.com/player/snapshot.php?alias=' + encodeURIComponent(c.alias), every: 20 })); };
      const bail = why => { if (cur !== me) return; if (c.alias) photo(); else fail(why); };
      const startVideo = src => {
      const v = document.createElement('video');
      v.muted = true; v.autoplay = true; v.playsInline = true;
      v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
      box.appendChild(v);
      v.addEventListener('playing', () => { if (cur === me) altOK(); });
      v.addEventListener('error', () => bail('video'));
      const go = () => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };
      if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = src; go(); }
      else {
        hlsLoad = hlsLoad || new Promise((ok, no) => {
          const sc = document.createElement('script');
          sc.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
          sc.onload = ok; sc.onerror = no; document.head.appendChild(sc);
        });
        hlsLoad.then(() => {
          if (cur !== me) return;
          if (!window.Hls || !Hls.isSupported()) return bail('no hls');
          hls = new Hls({ lowLatencyMode: false, backBufferLength: 30 });
          hls.on(Hls.Events.ERROR, (e, d) => { if (d.fatal) bail('hls ' + d.details); });
          hls.loadSource(src); hls.attachMedia(v);
          hls.on(Hls.Events.MANIFEST_PARSED, go);
        }, () => { hlsLoad = null; bail('no hls'); });
      }
      watchdog = setTimeout(() => {
        if (cur !== me || !v.paused) return;
        showMsg('Tap below to start this camera.', 'Start camera', () => { hideMsg(); go(); });
        watchdog = setTimeout(() => { if (cur === me && v.paused) bail('stuck'); }, 20000);
      }, 15000);
      };
      if (c.alias) {
        fetch('https://ipcamlive.com/player/getcamerastreamstate.php?alias=' + encodeURIComponent(c.alias) + '&_=' + Date.now())
          .then(r => r.json())
          .then(j => {
            if (cur !== me) return;
            const d = j && j.details;
            if (!d || d.streamavailable !== '1' || !d.streamid || !d.address) throw new Error('no stream');
            startVideo(String(d.address).replace(/^http:/, 'https:').replace(/\/?$/, '/') + 'streams/' + d.streamid + '/stream.m3u8');
          })
          .catch(photo);
      } else startVideo(c.src);
    }
  }

  /* ---------- tour timer ---------- */
  function resetTour() {
    clearTimeout(tourTimer);
    tourEnds = tourSecs ? Date.now() + tourSecs * 1000 : 0;
    if (tourSecs) tourTimer = setTimeout(() => show(randomIndex(), false), tourSecs * 1000);
    tourLabel();
  }
  function tourLabel() {
    if (!tourEnds) { $('tourleft').textContent = ''; return; }
    const s = Math.max(0, Math.round((tourEnds - Date.now()) / 1000));
    $('tourleft').textContent = '· next in ' + (s >= 60 ? Math.ceil(s / 60) + ' min' : s + ' s');
  }
  $('tour').value = String(tourSecs);
  if ($('tour').value !== String(tourSecs)) { tourSecs = 180; $('tour').value = '180'; }
  $('tour').addEventListener('change', e => { tourSecs = +e.target.value; store('tour', tourSecs); resetTour(); e.target.blur(); });

  /* ---------- clock ---------- */
  const fmtCache = {};
  function fmt(tz, opts) {
    const k = tz + JSON.stringify(opts);
    if (!fmtCache[k]) { try { fmtCache[k] = new Intl.DateTimeFormat(undefined, Object.assign({ timeZone: tz }, opts)); } catch (e) { fmtCache[k] = new Intl.DateTimeFormat(undefined, opts); } }
    return fmtCache[k];
  }
  function tick() {
    const c = CAMS[cur]; if (!c) return;
    const now = new Date();
    $('clock').textContent = fmt(c.tz, { hour: 'numeric', minute: '2-digit' }).format(now);
    $('day').textContent = fmt(c.tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
    tourLabel();
  }
  setInterval(tick, 1000);

  /* ---------- weather (Open-Meteo, no key) ---------- */
  const wxCache = {};
  const WMO = {
    0: ['Clear', 'clear'], 1: ['Mostly clear', 'clear'], 2: ['Partly cloudy', 'part'], 3: ['Overcast', 'cloud'],
    45: ['Fog', 'fog'], 48: ['Freezing fog', 'fog'],
    51: ['Light drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Heavy drizzle', 'rain'], 56: ['Freezing drizzle', 'sleet'], 57: ['Freezing drizzle', 'sleet'],
    61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 66: ['Freezing rain', 'sleet'], 67: ['Freezing rain', 'sleet'],
    71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow grains', 'snow'],
    80: ['Rain showers', 'rain'], 81: ['Rain showers', 'rain'], 82: ['Heavy showers', 'rain'], 85: ['Snow showers', 'snow'], 86: ['Snow showers', 'snow'],
    95: ['Thunderstorm', 'storm'], 96: ['Thunderstorm, hail', 'storm'], 99: ['Thunderstorm, hail', 'storm']
  };
  const cloudP = 'M14 38h20a8 8 0 00.6-16A11 11 0 0013.4 25 6.5 6.5 0 0014 38z';
  const ICON = {
    clear: d => d ? '<circle cx="24" cy="24" r="8"/><path d="M24 6v4M24 38v4M6 24h4M38 24h4M11.3 11.3l2.8 2.8M33.9 33.9l2.8 2.8M11.3 36.7l2.8-2.8M33.9 14.1l2.8-2.8"/>'
                  : '<path d="M31 9a14 14 0 1 0 8 23A12 12 0 0 1 31 9z"/><path d="M12 12v4M10 14h4"/>',
    part: d => (d ? '<circle cx="18" cy="18" r="6"/><path d="M18 6v3M6 18h3M9.5 9.5l2 2M26.5 9.5l-2 2"/>' : '<path d="M22 8a9 9 0 1 0 6 14 8 8 0 0 1-6-14z"/>') + '<path d="' + cloudP + '" transform="translate(4 4) scale(.9)"/>',
    cloud: () => '<path d="' + cloudP + '"/>',
    fog: () => '<path d="M8 18h32M6 26h36M10 34h28"/>',
    rain: () => '<path d="' + cloudP + '" transform="translate(0 -6)"/><path d="M17 37l-2 5M25 37l-2 5M33 37l-2 5"/>',
    sleet: () => '<path d="' + cloudP + '" transform="translate(0 -6)"/><path d="M17 37l-2 5M31 37l-2 5"/><circle cx="24" cy="40" r="1.4"/>',
    snow: () => '<path d="' + cloudP + '" transform="translate(0 -6)"/><path d="M17 36v6M14.4 37.5l5.2 3M14.4 40.5l5.2-3M31 36v6M28.4 37.5l5.2 3M28.4 40.5l5.2-3"/>',
    storm: () => '<path d="' + cloudP + '" transform="translate(0 -6)"/><path d="M25 33l-4 6h6l-4 6"/>'
  };
  // wttr.in (World Weather Online) codes, used only when Open-Meteo can't answer
  const WWO = {};
  [[113, 'Clear', 'clear'], [116, 'Partly cloudy', 'part'], [119, 'Cloudy', 'cloud'], [122, 'Overcast', 'cloud']].forEach(r => WWO[r[0]] = [r[1], r[2]]);
  [143, 248, 260].forEach(k => WWO[k] = ['Fog', 'fog']);
  [176, 263, 266, 293, 296, 299, 302, 305, 308, 353, 356, 359].forEach(k => WWO[k] = ['Rain', 'rain']);
  [179, 182, 185, 281, 284, 311, 314, 317, 320, 350, 362, 365, 374, 377].forEach(k => WWO[k] = ['Sleet', 'sleet']);
  [227, 230, 323, 326, 329, 332, 335, 338, 368, 371, 392, 395].forEach(k => WWO[k] = ['Snow', 'snow']);
  [200, 386, 389].forEach(k => WWO[k] = ['Thunderstorm', 'storm']);

  function fromOpenMeteo(d) {
    const w = d.current || {}, dd = d.daily || {};
    const m = WMO[w.weather_code] || ['', 'cloud'];
    const hm = t => t ? t.slice(11, 16) : '';
    return { label: m[0], icon: m[1], day: !!w.is_day, temp: w.temperature_2m, feels: w.apparent_temperature, hum: w.relative_humidity_2m,
      cloud: w.cloud_cover, press: w.surface_pressure, wind: w.wind_speed_10m, dir: w.wind_direction_10m || 0, precip: w.precipitation,
      rise: hm((dd.sunrise || [])[0]), set: hm((dd.sunset || [])[0]) };
  }
  function to24(t) { // "07:58 AM" -> "07:58"
    const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(t || ''); if (!m) return '';
    let h = +m[1] % 12; if (/PM/i.test(m[3])) h += 12;
    return String(h).padStart(2, '0') + ':' + m[2];
  }
  function fromWttr(d, c) {
    const w = (d.current_condition || [])[0] || {}, a = (((d.weather || [])[0] || {}).astronomy || [])[0] || {};
    const m = WWO[+w.weatherCode] || [((w.weatherDesc || [])[0] || {}).value || '', 'cloud'];
    const rise = to24(a.sunrise), set = to24(a.sunset), now = localHM(c);
    return { label: (m[0] || '').trim(), icon: m[1], day: rise && set ? now >= rise && now < set : true, temp: +w.temp_C, feels: +w.FeelsLikeC, hum: +w.humidity,
      cloud: +w.cloudcover, press: +w.pressure, wind: +w.windspeedKmph, dir: +w.winddirDegree || 0, precip: +w.precipMM, rise, set };
  }
  // "16:20" -> the same 12- or 24-hour style the clock uses on this device
  const h12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
  function hm12(t) {
    if (!h12) return t;
    let h = +t.slice(0, 2); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return h + ':' + t.slice(3, 5) + ' ' + ap;
  }
  function localHM(c) { return fmt(c.tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); }
  function getJSON(u) { return fetch(u).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => j && j.error ? Promise.reject(j.reason) : j); }

  function weather(c) {
    const k = c.lat + ',' + c.lon, hit = wxCache[k];
    if (hit && Date.now() - hit.t < 600000) return paintWx(c, hit.w);
    if (!hit) clearWx();
    const om = 'https://api.open-meteo.com/v1/forecast?latitude=' + c.lat + '&longitude=' + c.lon +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure' +
      '&daily=sunrise,sunset&timezone=auto&forecast_days=1&wind_speed_unit=kmh';
    const wt = 'https://wttr.in/' + c.lat + ',' + c.lon + '?format=j2';
    getJSON(om).then(fromOpenMeteo)
      .catch(() => getJSON(wt).then(d => fromWttr(d, c)))
      .then(w => { wxCache[k] = { t: Date.now(), w }; if (CAMS[cur] === c) paintWx(c, w); })
      .catch(() => { if (CAMS[cur] === c && !hit) $('cond').textContent = 'Weather unavailable'; });
  }
  function clearWx() {
    ['temp', 'feels'].forEach(id => $(id).textContent = '--°');
    $('hum').textContent = '--%'; $('cloud').textContent = '--%'; $('wind').textContent = '--'; $('press').textContent = '----'; $('sun').textContent = '--:--'; $('precip').textContent = '--';
    $('cond').textContent = ''; $('wxicon').innerHTML = '';
  }
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const r0 = v => isFinite(v) ? Math.round(v) : '--';
  function paintWx(c, w) {
    $('wxicon').innerHTML = (ICON[w.icon] || ICON.cloud)(w.day);
    $('temp').textContent = r0(w.temp) + '°C';
    $('cond').textContent = w.label;
    $('feels').textContent = r0(w.feels) + '°C';
    $('hum').textContent = r0(w.hum) + '%';
    $('cloud').textContent = r0(w.cloud) + '%';
    $('press').textContent = r0(w.press);
    $('precip').textContent = isFinite(w.precip) ? (+w.precip).toFixed(1) : '--';
    $('wind').textContent = r0(w.wind);
    $('windl').textContent = 'km/h from ' + dirs[Math.round(w.dir / 45) % 8];
    $('windsvg').style.transform = 'rotate(' + (w.dir + 180) + 'deg)';
    // the next sunrise or sunset, in the camera's local time
    const now = localHM(c);
    let label = 'sunset', t = w.set;
    // before sunrise or after sunset, show sunrise (tomorrow's is within a minute or two of today's)
    if (w.rise && (now < w.rise || (w.set && now >= w.set))) { label = 'sunrise'; t = w.rise; }
    $('sun').textContent = t ? hm12(t) : '--:--';
    $('sunl').textContent = label;
  }
  setInterval(() => { const c = CAMS[cur]; if (c) weather(c); }, 600000);

  /* ---------- message box ---------- */
  function showMsg(text, btn, fn) {
    const m = $('msg'); m.innerHTML = '';
    const p = document.createElement('div'); p.textContent = text; m.appendChild(p);
    if (btn) { const b = document.createElement('button'); b.className = 'pill'; b.textContent = btn; b.onclick = fn; m.appendChild(b); }
    m.hidden = false;
  }
  function hideMsg() { $('msg').hidden = true; }

  /* ---------- share ---------- */
  $('share').onclick = async () => {
    const c = CAMS[cur];
    const url = location.origin + location.pathname + (c ? '?cam=' + c.id : '');
    const data = { title: 'Winter Windows', text: c ? 'Live now: ' + c.place + ', ' + c.city + ' (with Christmas music)' : 'Live winter city cams with Christmas music', url };
    try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link', url); }
  };
  function toast(t) { showMsg(t); setTimeout(hideMsg, 1800); }

  /* ---------- sheets ---------- */
  function openSheet(id) { $(id).hidden = false; const f = $(id).querySelector('button'); if (f) f.focus(); }
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { b.closest('.sheet').hidden = true; });
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', e => { if (e.target === s && s.id !== 'start') s.hidden = true; }));
  $('about').onclick = () => openSheet('aboutp');
  function updateStat() {
    const ok = CAMS.length - bad.size;
    $('camstat').textContent = CAMS.length + ' cameras in ' + new Set(CAMS.map(c => c.country)).size + ' countries' + (bad.size ? '; ' + bad.size + ' offline right now, so they are skipped.' : '.');
  }

  /* ---------- big picture mode ---------- */
  let wake = null, idleT = 0;
  async function enterTV() {
    body.classList.add('tv');
    if (location.hash !== '#tv') history.replaceState(null, '', location.pathname + location.search + '#tv');
    const el = document.documentElement;
    try { if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen(); } catch (e) {}
    try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) {}
    keepAwake();
    layout(); poke();
  }
  function exitTV() {
    body.classList.remove('tv', 'idle');
    history.replaceState(null, '', location.pathname + location.search);
    try { if (document.fullscreenElement) document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen(); } catch (e) {}
    layout();
  }
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && tv() && !matchMedia('(display-mode: standalone)').matches) { /* stay in tv layout, user may want it windowed */ } layout(); });
  $('big').onclick = () => tv() ? exitTV() : enterTV();
  /* full screen on its own: hides the browser's bars, keeps the current layout */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const canFS = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const asApp = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  if (asApp && !canFS) $('fs').hidden = true;   // opened from the Home Screen: already full screen
  if (asApp) body.classList.add('app');
  // iOS 26 Home Screen web apps can leave video stuck after the app is reopened (a WebKit bug).
  // Starting the page afresh when it comes back to the foreground gets the cameras playing again.
  if (asApp) {
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 3000) location.reload();
    });
    window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  }
  $('fs').onclick = () => {
    if (!canFS) {
      // iPhone Safari and in-app browsers do not let pages go full screen; a Home Screen web app does
      if (isIOS) { openSheet('iosfs'); return; }
      showMsg("This browser doesn't let pages go full screen. Open the page in Chrome instead.", 'OK', hideMsg);
      return;
    }
    const el = document.documentElement;
    try {
      if (fsEl()) { if (document.exitFullscreen) document.exitFullscreen(); else document.webkitExitFullscreen(); }
      else if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } catch (e) {}
  };
  const fsIcon = () => { const on = !!fsEl(); body.classList.toggle('fs', on); const t = on ? 'Leave full screen' : 'Full screen'; $('fs').title = t; $('fs').setAttribute('aria-label', t); };
  document.addEventListener('fullscreenchange', fsIcon);
  document.addEventListener('webkitfullscreenchange', () => { fsIcon(); layout(); });
  // controls show on a tap, a key or mouse movement, and hide on a tap or after 8 seconds with no input
  let quietUntil = 0;
  function poke() {
    body.classList.remove('idle');
    clearTimeout(idleT);
    if (tv()) idleT = setTimeout(hideUI, 8000);
  }
  function hideUI() {
    if (document.querySelector('.sheet:not([hidden])') || $('top').contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return poke();
    clearTimeout(idleT);
    body.classList.add('idle');
    if (document.activeElement && document.activeElement !== body) document.activeElement.blur();
  }
  document.addEventListener('keydown', e => {
    // with the controls hidden, Left and Right change camera without bringing the controls back
    const was = body.classList.contains('idle'), k = e.key || '';
    setTimeout(() => { if (!(was && /^(ArrowLeft|ArrowRight|ChannelUp|ChannelDown|MediaTrackNext|MediaTrackPrevious|r|R|m|M|MediaPlayPause| )$/.test(k))) poke(); }, 0);
  }, { passive: true });
  document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && Date.now() > quietUntil && tv()) poke(); }, { passive: true });
  document.addEventListener('click', e => {
    if (!tv() || document.querySelector('.sheet:not([hidden])')) return;
    if (e.target.closest('#top, #music, #msg, a, button, select, input')) { poke(); return; }
    if (body.classList.contains('idle')) poke();
    else { hideUI(); quietUntil = Date.now() + 1500; }
  });

  /* ---------- keys and TV remotes ---------- */
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'select' || tag === 'input' && e.target.type !== 'range') return;
    const k = e.key, kc = e.keyCode;
    const open = document.querySelector('.sheet:not([hidden])');
    if (k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack' || kc === 10009 || kc === 461) {
      if (open && open.id !== 'start') { open.hidden = true; e.preventDefault(); return; }
      if (tv()) { exitTV(); e.preventDefault(); }
      return;
    }
    if (open) return;
    if (tag === 'input') return;
    // while TV controls are hidden, arrows change camera; when shown, arrows move focus as normal
    const hidden = tv() && body.classList.contains('idle');
    if ((k === 'ArrowRight' || k === 'ChannelUp' || k === 'MediaTrackNext') && (!tv() || hidden || k !== 'ArrowRight' || tag === 'body')) { step(1); e.preventDefault(); }
    else if ((k === 'ArrowLeft' || k === 'ChannelDown' || k === 'MediaTrackPrevious') && (!tv() || hidden || k !== 'ArrowLeft' || tag === 'body')) { step(-1); e.preventDefault(); }
    else if (k === 'r' || k === 'R' || k === 'ColorF0Red' || kc === 403) randomCam();
    else if (k === 'f' || k === 'F') tv() ? exitTV() : enterTV();
    else if (k === 'm' || k === 'M' || k === 'MediaPlayPause' || k === ' ' && tag === 'body' || kc === 10252 || kc === 415 || kc === 19) { music.toggle(); e.preventDefault(); }
    else if ((k === 'Enter' || kc === 13) && tag === 'body') { tv() ? poke() : enterTV(); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { if (hidden) { poke(); $('mplay').focus(); e.preventDefault(); } }
  });

  /* ---------- info box drawer: slide the box off to the left, or pull it back ---------- */
  function setDrawer(hide) {
    body.classList.toggle('infohide', hide);
    $('drawer').setAttribute('aria-expanded', String(!hide));
    $('drawer').setAttribute('aria-label', hide ? 'Show the info box' : 'Hide the info box');
    store('infohide', hide);
  }
  setDrawer(!!load('infohide', false));
  $('drawer').addEventListener('click', e => { e.stopPropagation(); setDrawer(!body.classList.contains('infohide')); });
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'select' || tag === 'input' || document.querySelector('.sheet:not([hidden])')) return;
    if (e.key === 'i' || e.key === 'I') setDrawer(!body.classList.contains('infohide'));
  });

  /* ---------- video sizing: fill the screen on TV, fit width on phone ---------- */
  function layout() {
    // big picture is drawn for 1920x1080 (1080x1920 upright) and scaled to the screen
    const port = innerHeight > innerWidth;
    body.style.setProperty('--u', Math.min(innerWidth / (port ? 1080 : 1920), innerHeight / (port ? 1920 : 1080)) + 'px');
    const top = $('top').offsetHeight;
    document.documentElement.style.setProperty('--toph', top + 'px');
    const st = $('stage').getBoundingClientRect();
    const W = st.width, H = st.height;
    let w, h;
    const portraitPhone = !tv() && matchMedia('(orientation:portrait) and (max-width:820px)').matches;
    if (portraitPhone) { w = W; h = W * 9 / 16; }
    else if (W / H > 16 / 9) { w = W; h = W * 9 / 16; }            // wider than video: fill width, crop top/bottom
    else { h = H; w = H * 16 / 9; }                                // taller: fill height, crop sides
    if (!tv() && !portraitPhone) { const r = Math.max(W / w, H / h); w *= r; h *= r; }
    $('frame').style.width = Math.ceil(w) + 'px';
    $('frame').style.height = Math.ceil(h) + 'px';
  }
  addEventListener('resize', layout);
  addEventListener('orientationchange', () => setTimeout(layout, 300));

  /* ---------- music bar ---------- */
  const music = window.WinterMusic;
  const mm = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  let seeking = false;
  music.on(s => {
    body.classList.toggle('playing', s.playing);
    $('mplay').setAttribute('aria-label', s.playing ? 'Pause music' : 'Play music');
    $('mtitle').textContent = s.title;
    $('mby').textContent = s.by;
    $('mpos').textContent = mm(s.pos);
    $('mlen').textContent = mm(s.len);
    if (!seeking) $('mseek').value = s.len ? Math.round(s.pos / s.len * 1000) : 0;
    $('mloop').classList.toggle('on', s.loop !== 'off');
    $('mloopn').textContent = s.loop === 'one' ? '1' : '';
    $('mloop').title = s.loop === 'all' ? 'Loop all songs' : s.loop === 'one' ? 'Loop this song' : 'Loop off';
    $('mloop').setAttribute('aria-label', $('mloop').title);
    $('mshuf').classList.toggle('on', s.shuffle);
    $('mvol').value = Math.round(s.vol * 100);
    const items = $('songlist').children;
    if (items.length !== s.list.length) {
      $('songlist').innerHTML = '';
      s.list.forEach((t, i) => {
        const li = document.createElement('li'), b = document.createElement('button');
        b.innerHTML = '<span></span><small></small>';
        b.firstChild.textContent = t.title; b.lastChild.textContent = t.by;
        b.onclick = () => { music.select(i); $('songs').hidden = true; };
        li.appendChild(b); $('songlist').appendChild(li);
      });
    }
    [].forEach.call($('songlist').children, (li, i) => li.classList.toggle('cur', i === s.i));
    if ('mediaSession' in navigator && s.started) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.by, album: 'Winter Windows' });
        navigator.mediaSession.playbackState = s.playing ? 'playing' : 'paused';
      } catch (e) {}
    }
  });
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => music.play());
      navigator.mediaSession.setActionHandler('pause', () => music.pause());
      navigator.mediaSession.setActionHandler('nexttrack', () => music.next());
      navigator.mediaSession.setActionHandler('previoustrack', () => music.prev());
    } catch (e) {}
  }
  $('mplay').onclick = () => music.toggle();
  $('mnext').onclick = () => music.next();
  $('mprev').onclick = () => music.prev();
  $('mloop').onclick = () => music.cycleLoop();
  $('mshuf').onclick = () => music.toggleShuffle();
  $('mlist').onclick = () => openSheet('songs');
  $('mseek').addEventListener('input', () => { seeking = true; });
  $('mseek').addEventListener('change', e => { seeking = false; music.seek(e.target.value / 1000); });
  $('mvol').addEventListener('input', e => music.setVolume(e.target.value / 100));

  /* ---------- start ---------- */
  function begin(withMusic) {
    $('start').hidden = true;
    if (withMusic) music.play();
    // the first tap also lets the cameras start with sound blocked, which iPhone needs
    try { if (isYT() && player && player.playVideo) player.playVideo(); } catch (e) {}
    const av = $('alt').querySelector('video'); if (av) av.play().catch(() => {});
    if (location.hash === '#tv') enterTV();
  }
  $('go').onclick = () => begin(true);
  $('goq').onclick = () => begin(false);

  // forget cameras that failed more than 2 hours ago
  const old = load('bad', {}); const fresh = {};
  Object.keys(old).forEach(id => { if (Date.now() - old[id] < 2 * 3600e3) fresh[id] = old[id]; });
  store('bad', fresh);
  CAMS.forEach(c => { if (fresh[c.id]) bad.add(c.idx); });
  if (bad.size > CAMS.length - 5) bad.clear();

  buildPicker();
  updateStat();
  layout();
  const q = new URLSearchParams(location.search).get('cam');
  let first = CAMS.findIndex(c => c.id === q);
  if (first < 0) first = randomIndex();
  bad.delete(first);
  show(first, false);
  if (location.hash === '#tv') body.classList.add('tv');
  layout();

  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);
})();
