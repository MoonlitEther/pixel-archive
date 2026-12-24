/* PIXEL ARCHIVE — 자료실 잡지 서가 v1.49 (pa-magshelf-v149.js)
   자료실(#materials) 잡지 아카이브를 서가형 표지 그리드로 보여 주는 모듈.
     · 잡지 필터 칩: MAGAZINES(publisher/시리즈)에서 자동 생성 — 새 잡지가 추가되면 칩과 권수도 자동
     · 구분 토글: 전체 / 본지 / 부록·공략집 — slug(-bonus/-special/-guide) 또는 제목·부제(부록/별책/공략집)로 자동 판별
     · 정렬: 최신순(기본) / 창간순, 연도별 보기 토글(기본 꺼짐 — 켜면 연도 헤더로 묶음)
     · 카드: 표지 썸네일(001.jpg) + 본지/부록 배지 + 시리즈 칩 + 제목 + 발행 연월·쪽수
     · 카드 클릭 → 기존 <canvas> 뷰어(v1.38 pa-magv-v138.js)의 openMagazine(id) 호출
   v1.38c 호환: 카드 버튼은 data-mag-open을 갖고, 버튼의 부모(article.ms-card)에 .magv-progress-note를
   두므로 뷰어를 닫을 때 pa-magv-v138.js의 paintCardsProgress()가 카드의 '이어보기 · 책갈피'를 즉시 갱신한다.
   index.html 변경은 head의 <link> 1줄, script 1줄, materialsPage의 mount() 1줄뿐이다.
   되돌리기: 이 파일과 pa-magshelf-v149.css를 지우고 index.html 연결을 되돌리면 v1.48 목록 그대로. */
(function () {
  'use strict';
  var LS_PROG = 'pa-mag-progress', LS_BM = 'pa-mag-bookmarks';
  /* 알려진 시리즈의 한글 이름. 모르는 시리즈는 제목 앞의 시리즈명(publisher)에서 자동으로 뽑는다. */
  var NAMES = {
    gamechamp: '게임챔프', netpower: '넷파워', pcchamp: 'PC챔프', gamepower: '게임파워',
    '3doalive': '3DO 얼라이브', '3do-alive': '3DO 얼라이브'
  };
  /* 7권처럼 적은 수에서는 연도 헤더가 한 줄에 한 권만 남겨 서가가 비어 보여 기본은 OFF.
     켜면 연도별 헤더로 묶고, 200권처럼 많은 권수에서도 그대로 쓸 수 있다. */
  var state = { series: 'all', type: 'all', sort: 'new', year: false };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lsJson(k, d) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? v : d; }
    catch (e) { return d; }
  }
  function list() {
    var M = window.PA_MAG && window.PA_MAG.list;
    return Array.isArray(M) ? M : [];
  }
  function coverSrc(m) {
    if (window.PA_MAG && typeof window.PA_MAG.src === 'function') return window.PA_MAG.src(m, 1);
    return m.dir + String(1).padStart(m.pad || 3, '0') + '.jpg';
  }
  function seriesKey(m) {
    var id = String(m.id || '');
    var mm = id.match(/^(.*?)-\d{4}-\d{2}/);
    if (mm && mm[1]) return mm[1];
    var p = String(m.publisher || '').trim();
    return p ? p.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '') : (id || '?');
  }
  function seriesLabel(key, m) {
    if (NAMES[key]) return NAMES[key];
    if (m) {
      var raw = String(m.title || '');
      var t = raw.replace(/\s*\d{4}\s*년.*$/, '').trim();
      if (t && t !== raw.trim()) return t;
      if (m.publisher) return String(m.publisher);
    }
    return key;
  }
  function isBonus(m) {
    var slug = String(m.id || '').toLowerCase();
    if (slug.indexOf('-bonus') >= 0 || slug.indexOf('-special') >= 0 || slug.indexOf('-guide') >= 0) return true;
    var t = String(m.title || '') + ' ' + String(m.subtitle || '');
    return /부록|별책|공략집/.test(t);
  }
  function fmtDate(d) {
    var p = String(d || '').split('-');
    return p.length >= 2 ? p[0] + '.' + p[1] : String(d || '');
  }
  function yearOf(m) { return String(m.date || '').slice(0, 4) || '연도 미상'; }
  function shortTitle(m, label) {
    var raw = String(m.title || ''), t = raw;
    if (label && t.indexOf(label) === 0) {
      t = t.slice(label.length).trim();
    } else if (m.publisher) {
      var re = new RegExp('^' + String(m.publisher).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i');
      t = t.replace(re, '').trim();
    }
    return t || raw;
  }
  function seriesInfo(all) {
    var by = {}, out = [];
    all.forEach(function (m) {
      var k = seriesKey(m);
      if (!by[k]) { by[k] = { key: k, label: seriesLabel(k, m), count: 0 }; out.push(by[k]); }
      by[k].count++;
    });
    return out;
  }
  function sorted(arr, sort) {
    var base = list();
    return arr.slice().sort(function (a, b) {
      var da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return sort === 'old' ? (da < db ? -1 : 1) : (da < db ? 1 : -1);
      var ba = isBonus(a) ? 1 : 0, bb = isBonus(b) ? 1 : 0;
      if (ba !== bb) return ba - bb; /* 같은 달이면 본지 → 부록 */
      return base.indexOf(a) - base.indexOf(b);
    });
  }

  function cardHtml(m) {
    var key = seriesKey(m), label = seriesLabel(key, m);
    var bonus = isBonus(m);
    var w = Number(m.width) || 978, h = Number(m.height) || 1330;
    var title = shortTitle(m, label);
    var seriesChip = String(m.publisher || label);
    var aria = String(m.title || '') + (m.subtitle ? ' — ' + m.subtitle : '') + ' · 잡지 뷰어로 읽기';
    return '<article class="ms-card" data-ms-id="' + esc(m.id) + '">' +
      '<button type="button" class="ms-card-btn" data-mag-open="' + esc(m.id) + '" aria-label="' + esc(aria) + '">' +
        '<span class="ms-cover" style="aspect-ratio:' + w + ' / ' + h + '">' +
          '<img src="' + esc(coverSrc(m)) + '" alt="" loading="lazy" decoding="async" draggable="false">' +
          '<span class="ms-badge ms-badge-type' + (bonus ? ' is-bonus' : '') + '">' + (bonus ? '부록' : '본지') + '</span>' +
          '<span class="ms-badge ms-badge-series">' + esc(seriesChip) + '</span>' +
        '</span>' +
        '<span class="ms-info">' +
          '<strong class="ms-title">' + esc(title) + '</strong>' +
          (m.subtitle ? '<span class="ms-sub">' + esc(m.subtitle) + '</span>' : '') +
          '<span class="ms-meta">' + esc(fmtDate(m.date)) + ' · ' + Number(m.pages) + 'P</span>' +
        '</span>' +
      '</button>' +
    '</article>';
  }

  function buildShell(pane, all, sinfo) {
    var mainN = 0;
    all.forEach(function (m) { if (!isBonus(m)) mainN++; });
    var bonusN = all.length - mainN;
    var sc = '<button type="button" class="ms-chip" data-ms-series="all" aria-pressed="false">전체 <b>(' + all.length + ')</b></button>';
    sinfo.forEach(function (s) {
      sc += '<button type="button" class="ms-chip" data-ms-series="' + esc(s.key) + '" aria-pressed="false">' + esc(s.label) + ' <b>(' + s.count + ')</b></button>';
    });
    pane.innerHTML =
      '<div class="ms-shelf">' +
        '<div class="ms-bar" role="region" aria-label="잡지 서가 필터와 정렬">' +
          '<div class="ms-row">' +
            '<span class="ms-label">잡지</span>' +
            '<div class="ms-chips" role="group" aria-label="잡지 시리즈 필터">' + sc + '</div>' +
          '</div>' +
          '<div class="ms-row ms-row2">' +
            '<div class="ms-seg" role="group" aria-label="구분 토글">' +
              '<button type="button" data-ms-type="all" aria-pressed="false">전체 <b>(' + all.length + ')</b></button>' +
              '<button type="button" data-ms-type="main" aria-pressed="false">본지 <b>(' + mainN + ')</b></button>' +
              '<button type="button" data-ms-type="bonus" aria-pressed="false">부록·공략집 <b>(' + bonusN + ')</b></button>' +
            '</div>' +
            '<div class="ms-seg" role="group" aria-label="정렬">' +
              '<button type="button" data-ms-sort="new" aria-pressed="false">최신순</button>' +
              '<button type="button" data-ms-sort="old" aria-pressed="false">창간순</button>' +
            '</div>' +
            '<button type="button" class="ms-toggle" data-ms-year="1" aria-pressed="false">연도별 보기</button>' +
            '<span class="ms-count" id="msCount" role="status" aria-live="polite"></span>' +
          '</div>' +
        '</div>' +
        '<div class="ms-body" id="msBody"></div>' +
      '</div>';
    pane.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!b || !pane.contains(b)) return;
      if (b.hasAttribute('data-ms-series')) { state.series = b.getAttribute('data-ms-series'); renderBody(pane); return; }
      if (b.hasAttribute('data-ms-type')) { state.type = b.getAttribute('data-ms-type'); renderBody(pane); return; }
      if (b.hasAttribute('data-ms-sort')) { state.sort = b.getAttribute('data-ms-sort'); renderBody(pane); return; }
      if (b.hasAttribute('data-ms-year')) { state.year = !state.year; renderBody(pane); return; }
      if (b.hasAttribute('data-ms-reset')) { state.series = 'all'; state.type = 'all'; renderBody(pane); return; }
    });
  }

  function updateBar(pane) {
    Array.prototype.forEach.call(pane.querySelectorAll('[data-ms-series]'), function (b) {
      var on = b.getAttribute('data-ms-series') === state.series;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    Array.prototype.forEach.call(pane.querySelectorAll('[data-ms-type]'), function (b) {
      var on = b.getAttribute('data-ms-type') === state.type;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    Array.prototype.forEach.call(pane.querySelectorAll('[data-ms-sort]'), function (b) {
      var on = b.getAttribute('data-ms-sort') === state.sort;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    Array.prototype.forEach.call(pane.querySelectorAll('[data-ms-year]'), function (b) {
      b.classList.toggle('on', state.year); b.setAttribute('aria-pressed', String(state.year));
    });
  }

  /* v1.38c와 같은 규칙(localStorage 키 동일)으로 카드 캡션을 그린다. */
  function paintNotes(pane) {
    var prog = lsJson(LS_PROG, {}), bms = lsJson(LS_BM, {});
    Array.prototype.forEach.call(pane.querySelectorAll('[data-mag-open]'), function (b) {
      var id = b.getAttribute('data-mag-open'), p = Number(prog[id]) || 0, n = (Array.isArray(bms[id]) ? bms[id] : []).length;
      var host = b.parentElement, note = host && host.querySelector('.magv-progress-note');
      if (!p && !n) { if (note) note.remove(); return; }
      if (!note && host) {
        note = document.createElement('span');
        note.className = 'magv-progress-note';
        host.appendChild(note);
      }
      if (note) note.textContent = (p > 1 ? '이어보기 ' + p + '쪽' : '') + (p > 1 && n ? ' · ' : '') + (n ? '책갈피 ' + n : '');
    });
  }
  function bindOpen(pane) {
    Array.prototype.forEach.call(pane.querySelectorAll('[data-mag-open]'), function (b) {
      b.onclick = function () {
        if (typeof window.openMagazine === 'function') window.openMagazine(b.getAttribute('data-mag-open'));
      };
    });
  }

  function renderBody(pane) {
    var all = list();
    var filtered = all.filter(function (m) {
      if (state.series !== 'all' && seriesKey(m) !== state.series) return false;
      if (state.type === 'main' && isBonus(m)) return false;
      if (state.type === 'bonus' && !isBonus(m)) return false;
      return true;
    });
    var items = sorted(filtered, state.sort);
    var body = pane.querySelector('#msBody'), count = pane.querySelector('#msCount');
    updateBar(pane);
    if (count) count.textContent = items.length === all.length ? '전체 ' + all.length + '권' : items.length + '권 / 전체 ' + all.length + '권';
    if (!body) return;
    if (!items.length) {
      body.innerHTML = '<div class="archive-empty ms-empty"><strong>조건에 맞는 잡지가 없습니다</strong><p>잡지나 구분 필터를 전체로 바꿔 보세요.</p><button type="button" class="ms-chip ms-reset" data-ms-reset="1">전체 보기</button></div>';
      return;
    }
    var html = '';
    if (state.year) {
      var groups = [], gi = {};
      items.forEach(function (m) {
        var y = yearOf(m);
        if (!(y in gi)) { gi[y] = groups.length; groups.push({ y: y, items: [] }); }
        groups[gi[y]].items.push(m);
      });
      groups.forEach(function (g) {
        html += '<section class="ms-year" data-ms-year="' + esc(g.y) + '">' +
          '<h3 class="ms-year-head"><span>' + esc(g.y === '연도 미상' ? g.y : g.y + '년') + '</span><i>' + g.items.length + '권</i></h3>' +
          '<div class="ms-grid">' + g.items.map(cardHtml).join('') + '</div></section>';
      });
    } else {
      html = '<div class="ms-grid">' + items.map(cardHtml).join('') + '</div>';
    }
    body.innerHTML = html;
    paintNotes(pane);
    bindOpen(pane);
  }

  function mount() {
    var pane = document.getElementById('mtabMag');
    if (!pane) return false;
    if (pane.getAttribute('data-ms-mounted') === '1' && pane.querySelector('.ms-shelf')) return true;
    var all = list();
    if (!all.length) return false;
    pane.setAttribute('data-ms-mounted', '1');
    buildShell(pane, all, seriesInfo(all));
    renderBody(pane);
    return true;
  }
  function refresh() {
    var pane = document.getElementById('mtabMag');
    if (pane && pane.getAttribute('data-ms-mounted') === '1' && pane.querySelector('.ms-shelf')) renderBody(pane);
  }

  function boot() { mount(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('hashchange', function () { setTimeout(boot, 0); });
  setTimeout(boot, 600);

  window.PAMagShelf = {
    mount: mount, refresh: refresh, state: state, version: '1.49',
    isBonus: isBonus, seriesKey: seriesKey, seriesLabel: seriesLabel, seriesInfo: seriesInfo
  };
})();
