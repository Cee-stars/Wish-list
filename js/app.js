/* ============================================================
   きめるやつ — 下にスライドして「これにする」を決めるアプリ
   データは端末の localStorage にだけ保存されます。
   ============================================================ */
(() => {
'use strict';

const KEY = 'kimeru.v1';
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- カードの色パレット ---------- */
const PALETTES = [
  ['#BFE3E0', '#8CC7C1'], ['#FFD9A0', '#F7B36B'], ['#E7C9F2', '#C49BDC'],
  ['#FFC9C2', '#F29389'], ['#D8E8A8', '#AFCE74'], ['#C6D7F7', '#97B3EC'],
  ['#F7E3A1', '#E8C65C'], ['#CFE8C8', '#9ECF92'],
];
const EMOJIS = ['🍜','🍣','🍛','🍝','🍔','🥟','🍕','🍱','☕','🍰','🧋','🥗',
                '👟','📚','🎧','👕','💄','🪴','🎮','🛋','✨','🎁'];

/* ---------- 初期データ ---------- */
const SEED = [
  { name: 'ラーメン',       kind: 'eat', emoji: '🍜', note: '' },
  { name: '寿司',           kind: 'eat', emoji: '🍣', note: 'ちょっと贅沢' },
  { name: 'カレー',         kind: 'eat', emoji: '🍛', note: '' },
  { name: 'ハンバーガー',   kind: 'eat', emoji: '🍔', note: '' },
  { name: 'パスタ',         kind: 'eat', emoji: '🍝', note: '' },
  { name: 'スニーカー',     kind: 'buy', emoji: '👟', note: '¥12,000' },
  { name: '気になってた本', kind: 'buy', emoji: '📚', note: '' },
  { name: 'ヘッドホン',     kind: 'buy', emoji: '🎧', note: 'ボーナスで' },
];

/* ---------- 状態 ---------- */
let state = load();
let filter = 'all';
let index  = 0;            // 表示中のカード（絞り込み後の配列のindex）
let pending = null;        // 結果画面に出している候補
let editingId = null;

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.items)) return raw;
  } catch (_) {}
  return {
    items: SEED.map((s, i) => ({ id: uid() + i, ...s })),
    history: [],
  };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {}
}
function uid() { return Math.random().toString(36).slice(2, 9); }

const visible = () => state.items.filter(it => filter === 'all' || it.kind === filter);
const paletteOf = it => PALETTES[[...it.id].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTES.length];
const kindLabel = k => (k === 'eat' ? '食べる' : '買う');

/* ============================================================
   デッキ描画
   ============================================================ */
const fan      = $('#fan');
const stage    = $('#stage');
const dropzone = $('#dropzone');
const hint     = $('#hint');
const dotsBox  = $('#dots');
let cardEls = [];
let slotEl  = null;

function renderDeck() {
  const list = visible();
  index = Math.max(0, Math.min(index, list.length - 1));

  fan.innerHTML = '';
  cardEls = [];
  $('#empty').hidden = list.length > 0;

  slotEl = document.createElement('div');
  slotEl.className = 'slot';
  fan.appendChild(slotEl);

  list.forEach((item, i) => {
    const [c1, c2] = paletteOf(item);
    const el = document.createElement('div');
    el.className = 'card';
    el.style.setProperty('--c1', c1);
    el.style.setProperty('--c2', c2);
    el.dataset.i = i;
    el.innerHTML =
      `<span class="card-kind">${kindLabel(item.kind)}</span>
       <div class="card-emoji">${item.emoji || '✨'}</div>
       <div class="card-name"></div>
       <div class="card-note"></div>`;
    $('.card-name', el).textContent = item.name;
    $('.card-note', el).textContent = item.note || '';
    el.addEventListener('click', () => {
      if (dragMoved) return;
      const d = i - index;
      if (d !== 0) { index = i; layout(); }
    });
    fan.appendChild(el);
    cardEls.push(el);
  });

  dotsBox.innerHTML = list
    .slice(0, 12)
    .map((_, i) => `<span class="dot${i === index ? ' is-on' : ''}"></span>`)
    .join('');

  $('#head-icon').textContent = filter === 'buy' ? '🛍️' : filter === 'eat' ? '🍽️' : '🎁';
  $('#head-title').innerHTML = filter === 'buy'
    ? '今日は<br>どれを買う？'
    : filter === 'eat' ? '今日は<br>なに食べる？' : '今日は<br>どれにする？';

  layout();
}

/* 連続的なファン配置。frac は小数のindexでもOK */
function layout(frac = index, dropY = 0) {
  const w = cardEls[0]?.offsetWidth || 180;
  cardEls.forEach((el, i) => {
    const d  = i - frac;
    const ad = Math.abs(d);
    if (ad > 2.6) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; return; }
    const x   = Math.sign(d) * w * (0.80 * Math.min(ad, 1) + 0.52 * Math.max(0, ad - 1));
    const rot = Math.max(-22, Math.min(22, d * 11));
    let   sc  = 1 - 0.07 * Math.min(ad, 2);
    const y   = (i === index ? dropY : 0) + Math.min(ad, 2) * 6;
    if (i === index && dropY > 0) sc *= 1 - Math.min(dropY / 700, 0.22);
    el.style.opacity = ad <= 1 ? '1' : String(Math.max(0, 1 - (ad - 1) * 0.55));
    el.style.pointerEvents = 'auto';
    el.style.zIndex = String(10 - Math.round(ad * 2));
    el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg) scale(${sc})`;
    el.classList.toggle('is-center', Math.abs(d) < 0.5);
  });
  $$('.dot', dotsBox).forEach((d, i) => d.classList.toggle('is-on', i === index));
}

window.addEventListener('resize', () => layout());

/* ============================================================
   ジェスチャー（左右＝切り替え / 下＝決定）
   ============================================================ */
let drag = null, dragMoved = false;
const THRESHOLD = () => Math.min(150, Math.max(90, stage.clientHeight * 0.26));

stage.addEventListener('pointerdown', e => {
  const list = visible();
  if (!list.length) return;
  const card = e.target.closest('.card');
  if (!card) return;
  drag = {
    x0: e.clientX, y0: e.clientY, axis: null,
    id: e.pointerId, fromCenter: Number(card.dataset.i) === index,
  };
  dragMoved = false;
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;

  if (!drag.axis) {
    if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
    drag.axis = Math.abs(dy) > Math.abs(dx) * 1.1 && dy > 0 && drag.fromCenter ? 'y' : 'x';
    cardEls.forEach(el => el.classList.add('is-dragging'));
    if (drag.axis === 'y') slotEl?.classList.add('is-on');
    dragMoved = true;
  }

  if (drag.axis === 'x') {
    const w = cardEls[0]?.offsetWidth || 180;
    const max = visible().length - 1;
    let frac = index - dx / (w * 0.95);
    frac = Math.max(-0.4, Math.min(max + 0.4, frac));     // 端で粘る
    layout(frac);
  } else {
    const y = Math.min(Math.max(0, dy), THRESHOLD() * 1.35);
    const hot = dy > THRESHOLD();
    layout(index, y);
    const c = cardEls[index];
    if (c) c.style.opacity = String(Math.max(0.25, 1 - y / (THRESHOLD() * 3)));
    dropzone.classList.toggle('is-hot', hot);
    hint.classList.toggle('is-hot', hot);
    hint.textContent = hot ? 'はなして決定！' : '下にスライドして決定';
    if (hot && !drag.buzzed) { buzz(8); drag.buzzed = true; }
    if (!hot) drag.buzzed = false;
  }
});

function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const d = drag; drag = null;
  cardEls.forEach(el => el.classList.remove('is-dragging'));
  if (d.axis !== 'y') slotEl?.classList.remove('is-on');
  dropzone.classList.remove('is-hot');
  hint.classList.remove('is-hot');
  hint.textContent = '下にスライドして決定';

  if (!d.axis || !e) { layout(); return; }
  const dx = e.clientX - d.x0;
  const dy = e.clientY - d.y0;

  if (d.axis === 'x') {
    const max = visible().length - 1;
    if (Math.abs(dx) > 48) index = Math.max(0, Math.min(max, index + (dx < 0 ? 1 : -1)));
    layout();
    buzz(4);
  } else if (dy > THRESHOLD()) {
    decide();
  } else {
    const c = cardEls[index];
    if (c) c.style.opacity = '1';
    slotEl?.classList.remove('is-on');
    layout();
  }
  setTimeout(() => { dragMoved = false; }, 60);
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', () => endDrag(null));

function buzz(ms) { try { navigator.vibrate?.(ms); } catch (_) {} }

/* ============================================================
   決定 → 「決めています…」 → 結果
   ============================================================ */
function decide() {
  const item = visible()[index];
  if (!item) return;
  pending = item;
  buzz([10, 40, 20]);

  const c = cardEls[index];
  if (c) {
    c.classList.remove('is-dragging');
    c.style.transform += ' translateY(60vh)';
    c.style.opacity = '0';
  }
  slotEl?.classList.add('is-on');

  setTimeout(() => {
    $('#activating').hidden = false;
    slotEl?.classList.remove('is-on');
    setTimeout(showResult, 1400);
  }, 260);
}

function showResult() {
  $('#activating').hidden = true;
  const [c1, c2] = paletteOf(pending);
  const card = $('#result-card');
  card.style.setProperty('--c1', c1);
  card.style.setProperty('--c2', c2);
  card.innerHTML = `<div class="e">${pending.emoji || '✨'}</div>
                    <div class="k">${kindLabel(pending.kind)}</div>`;
  $('#result-title').textContent = pending.name;
  $('#result-sub').textContent = pending.note
    || (pending.kind === 'eat' ? 'これを食べよう。' : 'これを買おう。');
  show('result-screen');
  confetti();
  renderDeck();
}

/* ---------- 紙吹雪 ---------- */
const cv = $('#confetti');
function confetti() {
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cols = ['#FFB43D', '#FF7A6B', '#8CC7C1', '#F7E3A1', '#C49BDC', '#AFCE74'];
  const P = Array.from({ length: 70 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.5,
    y: H * 0.42 + (Math.random() - 0.5) * 60,
    vx: (Math.random() - 0.5) * 7,
    vy: -5 - Math.random() * 8,
    s: 5 + Math.random() * 6,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    c: cols[(Math.random() * cols.length) | 0],
  }));

  let t = 0;
  (function frame() {
    ctx.clearRect(0, 0, W, H);
    t++;
    P.forEach(p => {
      p.vy += 0.28; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vx *= 0.995;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - t / 150);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      ctx.restore();
    });
    if (t < 150 && $('#result-screen').classList.contains('is-active')) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, W, H);
  })();
}

/* ============================================================
   画面遷移
   ============================================================ */
function show(id) {
  $$('.screen').forEach(s => s.classList.remove('is-active', 'is-enter'));
  const el = document.getElementById(id);
  el.classList.add('is-active', 'is-enter');
}
const backToDeck = () => { show('deck-screen'); renderDeck(); };

$('#btn-result-close').onclick = backToDeck;
$('#btn-redo').onclick = backToDeck;
$('#btn-done').onclick = () => {
  state.history.unshift({
    id: uid(), name: pending.name, kind: pending.kind,
    emoji: pending.emoji, note: pending.note, at: Date.now(),
  });
  state.history = state.history.slice(0, 100);
  save();
  toast(`「${pending.name}」に決定！`);
  backToDeck();
};

$('#filters').addEventListener('click', e => {
  const b = e.target.closest('.chip');
  if (!b) return;
  $$('.chip', $('#filters')).forEach(c => c.classList.toggle('is-on', c === b));
  filter = b.dataset.kind;
  index = 0;
  renderDeck();
});

/* ============================================================
   候補リスト
   ============================================================ */
$('#btn-manage').onclick = () => { renderList(); show('manage-screen'); };
$('#btn-manage-close').onclick = backToDeck;
$('#btn-add').onclick = () => openSheet(null);
$('#btn-empty-add').onclick = () => { renderList(); show('manage-screen'); openSheet(null); };

function renderList() {
  const box = $('#item-list');
  if (!state.items.length) {
    box.innerHTML = '<p class="list-empty">右上の ＋ から候補を追加してください</p>';
    return;
  }
  box.innerHTML = '';
  state.items.forEach((it, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.animationDelay = Math.min(i * 22, 300) + 'ms';
    row.innerHTML =
      `<span class="row-e">${it.emoji || '✨'}</span>
       <div class="row-main"><div class="row-name"></div><div class="row-sub"></div></div>
       <span class="row-tag">${kindLabel(it.kind)}</span>`;
    $('.row-name', row).textContent = it.name;
    $('.row-sub', row).textContent = it.note || 'タップして編集';
    row.onclick = () => openSheet(it.id);
    box.appendChild(row);
  });
}

/* ---------- 追加・編集シート ---------- */
const sheet = $('#sheet');
let pickedEmoji = EMOJIS[0], pickedKind = 'eat';

$('#f-emoji').innerHTML = EMOJIS
  .map(e => `<button type="button" class="emoji-btn" data-e="${e}">${e}</button>`).join('');

$('#f-emoji').addEventListener('click', e => {
  const b = e.target.closest('.emoji-btn');
  if (!b) return;
  pickedEmoji = b.dataset.e;
  $$('.emoji-btn').forEach(x => x.classList.toggle('is-on', x === b));
});
$('#f-kind').addEventListener('click', e => {
  const b = e.target.closest('.seg-btn');
  if (!b) return;
  pickedKind = b.dataset.kind;
  $$('.seg-btn', $('#f-kind')).forEach(x => x.classList.toggle('is-on', x === b));
});

function openSheet(id) {
  editingId = id;
  const it = id ? state.items.find(x => x.id === id) : null;
  $('#sheet-title').textContent = it ? '候補を編集' : '候補を追加';
  $('#f-name').value = it?.name || '';
  $('#f-note').value = it?.note || '';
  pickedKind  = it?.kind  || 'eat';
  pickedEmoji = it?.emoji || EMOJIS[0];
  $$('.seg-btn', $('#f-kind')).forEach(x => x.classList.toggle('is-on', x.dataset.kind === pickedKind));
  $$('.emoji-btn').forEach(x => x.classList.toggle('is-on', x.dataset.e === pickedEmoji));
  $('#btn-delete').hidden = !it;
  sheet.hidden = false;
  setTimeout(() => $('#f-name').focus(), 250);
}
function closeSheet() { sheet.hidden = true; editingId = null; }
$('#sheet-backdrop').onclick = closeSheet;

$('#sheet-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  if (!name) return;
  const data = { name, kind: pickedKind, emoji: pickedEmoji, note: $('#f-note').value.trim() };
  if (editingId) Object.assign(state.items.find(x => x.id === editingId), data);
  else state.items.push({ id: uid(), ...data });
  save(); closeSheet(); renderList();
  toast(editingId ? '保存しました' : `「${name}」を追加しました`);
});

$('#btn-delete').onclick = () => {
  state.items = state.items.filter(x => x.id !== editingId);
  save(); closeSheet(); renderList(); toast('削除しました');
};

/* ============================================================
   履歴
   ============================================================ */
$('#btn-history').onclick = () => { renderHistory(); show('history-screen'); };
$('#btn-history-close').onclick = backToDeck;
$('#btn-history-clear').onclick = () => {
  if (!state.history.length) return;
  if (confirm('記録をすべて消しますか？')) { state.history = []; save(); renderHistory(); }
};

function renderHistory() {
  const box = $('#history-list');
  if (!state.history.length) {
    box.innerHTML = '<p class="list-empty">まだ記録はありません</p>';
    return;
  }
  box.innerHTML = '';
  state.history.forEach((h, i) => {
    const d = new Date(h.at);
    const row = document.createElement('div');
    row.className = 'row';
    row.style.animationDelay = Math.min(i * 22, 300) + 'ms';
    row.innerHTML =
      `<span class="row-e">${h.emoji || '✨'}</span>
       <div class="row-main"><div class="row-name"></div>
       <div class="row-sub">${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</div></div>
       <span class="row-tag">${kindLabel(h.kind)}</span>`;
    $('.row-name', row).textContent = h.name;
    box.appendChild(row);
  });
}

/* ---------- トースト ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1900);
}

/* ---------- キーボード（PC確認用） ---------- */
window.addEventListener('keydown', e => {
  if (!$('#deck-screen').classList.contains('is-active')) return;
  const max = visible().length - 1;
  if (e.key === 'ArrowRight') { index = Math.min(max, index + 1); layout(); }
  if (e.key === 'ArrowLeft')  { index = Math.max(0, index - 1);  layout(); }
  if (e.key === 'ArrowDown' || e.key === 'Enter') decide();
});

/* ---------- 起動 ---------- */
renderDeck();
})();
