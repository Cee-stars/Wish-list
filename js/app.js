/* ============================================================
   きめるやつ — 下にスライドして「これにする」を決めるアプリ
   データ（写真を含む）は端末の localStorage にだけ保存されます。
   ============================================================ */
(() => {
'use strict';

const KEY = 'kimeru.v1';
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* 写真がないカード用のパステル */
const PALETTES = [
  ['#BFE3E0', '#8CC7C1'], ['#FFD9A0', '#F7B36B'], ['#E7C9F2', '#C49BDC'],
  ['#FFC9C2', '#F29389'], ['#D8E8A8', '#AFCE74'], ['#C6D7F7', '#97B3EC'],
  ['#F7E3A1', '#E8C65C'], ['#CFE8C8', '#9ECF92'],
];
const EMOJIS = ['🍜','🍣','🍛','🍝','🍔','🥟','🍕','🍱','☕','🍰','🧋','🥗',
                '👟','📚','🎧','👕','💄','🪴','🎮','🛋','✨','🎁'];

const SEED = [
  { name: 'ラーメン',       kind: 'eat', emoji: '🍜', note: '' },
  { name: '寿司',           kind: 'eat', emoji: '🍣', note: 'ちょっと贅沢' },
  { name: 'カレー',         kind: 'eat', emoji: '🍛', note: '' },
  { name: 'スニーカー',     kind: 'buy', emoji: '👟', note: '¥12,000' },
  { name: '気になってた本', kind: 'buy', emoji: '📚', note: '' },
];

/* ============================================================
   振動（ハプティクス）
   - Android / Chrome: Vibration API
   - iOS 17.4+: switch トグルのハプティクスを借りる回避策
   ============================================================ */
const Haptics = (() => {
  const canVibrate = typeof navigator.vibrate === 'function';
  let label = null, input = null, last = 0;

  /* iOS 17.4+ の switch は、切り替わるときに OS のハプティクスが鳴る。
     これを借りる。画面外や display:none だと鳴らないことがあるので、
     1px で実際に描画しておく。 */
  function build() {
    if (label) return;
    input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = 'haptic-switch';
    input.tabIndex = -1;
    label = document.createElement('label');
    label.htmlFor = input.id;
    const css = 'position:fixed;right:0;bottom:0;width:1px;height:1px;' +
                'opacity:.001;pointer-events:none;z-index:-1;margin:0;padding:0;border:0';
    input.style.cssText = css;
    label.style.cssText = css;
    document.body.append(input, label);
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', build);
  else build();

  /* pattern: Vibration API 用 / taps: iOS で何回コツッとさせるか */
  function fire(pattern, taps = 1, gap = 110) {
    if (!hapticOn) return;
    const now = performance.now();
    if (now - last < 40) return;
    last = now;
    if (canVibrate) { try { navigator.vibrate(pattern); } catch (_) {} return; }
    build();
    if (!label) return;
    for (let i = 0; i < Math.min(taps, 4); i++) setTimeout(() => {
      try { label.click(); } catch (_) {}
    }, i * gap);
  }

  return {
    tick : () => fire(7),
    light: () => fire(5),
    thud : () => { last = 0; fire([0, 22, 55, 16], 2, 90); },
    ok   : () => { last = 0; fire([0, 18, 45, 26, 40, 48], 3, 120); },
    /* Vibration API が無い端末では、ボタンを指でタップしたこと自体が振動源。
       コードからの切り替えは iOS 26.5 以降どうせ鳴らないので何もしない。 */
    test : () => { if (canVibrate) { last = 0; fire([0, 30, 80, 30, 80, 60]); } },
    nativeVibrate: canVibrate,
  };
})();

/* ============================================================
   効果音（その場で合成。音声ファイルなし）
   iOS は Vibration API が無いので、手触りはこちらで補う。
   ============================================================ */
const SFX = (() => {
  let ctx = null, master = null, ready = false;

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (_) { return; }
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      // マナーモードでも鳴るように（Safari 16.4+）
      try { navigator.audioSession.type = 'playback'; } catch (_) {}
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    ready = ctx.state === 'running';
  }

  const on = () => soundOn && ctx && ctx.state === 'running';

  /* 単音 */
  function tone(freq, dur, { type = 'triangle', gain = .18, to = 0, delay = 0 } = {}) {
    if (!on()) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(50, to), t0 + dur);
    g.gain.setValueAtTime(.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + .006);
    g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(g).connect(master);
    o.start(t0); o.stop(t0 + dur + .03);
  }

  /* 「カチッ」用のノイズ */
  function noise(dur, { gain = .1, hp = 1400, delay = 0 } = {}) {
    if (!on()) return;
    const t0 = ctx.currentTime + delay;
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t0); src.stop(t0 + dur + .02);
  }

  return {
    unlock,
    /* 引っぱるほど音が上がる（ラチェットのような刻み） */
    tick(step = 0) {
      const f = 540 + Math.min(step, 6) * 70;
      noise(.022, { gain: .05, hp: 2600 });
      tone(f, .035, { type: 'square', gain: .035 });
    },
    swipe() { noise(.05, { gain: .045, hp: 900 }); },
    /* しきい値を超えた瞬間の「ゴトッ」 */
    thud() {
      noise(.06, { gain: .1, hp: 700 });
      tone(170, .14, { type: 'sine', gain: .22, to: 105 });
      tone(660, .07, { type: 'triangle', gain: .07, delay: .01 });
    },
    /* 届かずに戻るとき */
    spring() { tone(620, .14, { type: 'sine', gain: .1, to: 260 }); },
    /* 決定 */
    ok() {
      noise(.09, { gain: .07, hp: 500 });
      [[523, 0], [784, .085], [1046, .17]].forEach(([f, d]) =>
        tone(f, .2, { type: 'triangle', gain: .16, delay: d }));
      tone(1568, .5, { type: 'sine', gain: .05, delay: .26 });
    },
    /* 決めています… の待ち音 */
    wait() {
      [[392, 0], [440, .3], [494, .6], [587, .9]].forEach(([f, d]) =>
        tone(f, .22, { type: 'sine', gain: .06, delay: d }));
    },
    /* 結果のきらめき */
    sparkle() {
      [1318, 1760, 2093, 2637].forEach((f, i) =>
        tone(f, .3, { type: 'sine', gain: .055, delay: i * .06 }));
    },
    tap() { noise(.02, { gain: .04, hp: 2000 }); },
  };
})();

/* 振動と音をいっしょに出す */
const FX = {
  tick : s => { Haptics.tick();  SFX.tick(s); },
  light: ()  => { Haptics.light(); SFX.tap(); },
  swipe: ()  => { Haptics.light(); SFX.swipe(); },
  thud : ()  => { Haptics.thud();  SFX.thud(); },
  spring:()  => { Haptics.tick();  SFX.spring(); },
  ok   : ()  => { Haptics.ok();    SFX.ok(); },
};

/* ============================================================
   状態
   ============================================================ */
let state = load();
let soundOn = state.sound !== false;
let hapticOn = state.haptic !== false;
let filter = 'all';
let index = 0;
let pending = null;
let editingId = null;
let sheetFrom = 'list';
let draftPhoto = null;   // 編集シートで選択中の写真 {photo, tone}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.items)) return raw;
  } catch (_) {}
  return { items: SEED.map((s, i) => ({ id: uid() + i, ...s })), history: [], sound: true, haptic: true };
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    toast('保存できませんでした。写真の枚数を減らしてください');
    return false;
  }
}
function uid() { return Math.random().toString(36).slice(2, 9); }

const visible = () => state.items.filter(it => filter === 'all' || it.kind === filter);
const paletteOf = it => it.tone || PALETTES[[...it.id].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTES.length];
const kindLabel = k => (k === 'eat' ? '食べる' : '買う');

/* ============================================================
   写真を「動画みたいな見た目」に自動加工する
   ============================================================ */
const PW = 420, PH = 588;            // カードと同じ 5:7

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('decode'));
    img.src = src;
  });
}

async function processPhoto(file) {
  const url = URL.createObjectURL(file);
  let img;
  try { img = await loadImage(url); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }

  const cv = document.createElement('canvas');
  cv.width = PW; cv.height = PH;
  const x = cv.getContext('2d');

  // 1. カードの形に中央トリミング（cover）＋ 彩度とコントラストを少し上げる
  const s = Math.max(PW / img.width, PH / img.height);
  const w = img.width * s, h = img.height * s;
  try { x.filter = 'saturate(1.18) contrast(1.08) brightness(.95)'; } catch (_) {}
  x.drawImage(img, (PW - w) / 2, (PH - h) / 2, w, h);
  x.filter = 'none';

  // 2. 代表色を拾う（フチの光と結果画面の背景に使う）
  const tone = toneOf(x);

  // 3. 暖色グレーディング（どんな写真も同じトーンに揃える）
  x.globalCompositeOperation = 'soft-light';
  x.fillStyle = 'rgba(255,168,60,.42)';
  x.fillRect(0, 0, PW, PH);
  x.globalCompositeOperation = 'source-over';

  // 4. 上下の暗がり（文字を乗せるため）
  const top = x.createLinearGradient(0, 0, 0, PH * .34);
  top.addColorStop(0, 'rgba(10,7,4,.5)'); top.addColorStop(1, 'rgba(10,7,4,0)');
  x.fillStyle = top; x.fillRect(0, 0, PW, PH * .34);

  const bottom = x.createLinearGradient(0, PH * .34, 0, PH);
  bottom.addColorStop(0, 'rgba(10,7,4,0)');
  bottom.addColorStop(.62, 'rgba(10,7,4,.52)');
  bottom.addColorStop(1, 'rgba(10,7,4,.88)');
  x.fillStyle = bottom; x.fillRect(0, PH * .34, PW, PH * .66);

  // 5. まわりを少し落とす（ビネット）
  const vig = x.createRadialGradient(PW / 2, PH / 2, PH * .24, PW / 2, PH / 2, PH * .74);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)');
  x.fillStyle = vig; x.fillRect(0, 0, PW, PH);

  return { photo: cv.toDataURL('image/jpeg', .72), tone };
}

/* 平均色から、明るめ・暗めの2色を作る */
function toneOf(ctx) {
  let r = 0, g = 0, b = 0, n = 0;
  try {
    const d = ctx.getImageData(0, 0, PW, PH).data;
    for (let i = 0; i < d.length; i += 4 * 97) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  } catch (_) { return null; }
  if (!n) return null;
  r /= n; g /= n; b /= n;
  const mul = (v, amt) => Math.max(0, Math.min(255, Math.round(v * amt)));
  const hex = (...c) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  return [
    hex(mul(r, 1.25), mul(g, 1.12), mul(b, .98)),
    hex(mul(r, .72),  mul(g, .64),  mul(b, .6)),
  ];
}

/* ============================================================
   デッキ描画
   ============================================================ */
const fan       = $('#fan');
const stage     = $('#stage');
const dropzone  = $('#dropzone');
const hint      = $('#hint');
const headTitle = $('#head-title');
const dotsBox   = $('#dots');
let cardEls = [];
let slotEl  = null;

function titleText() {
  return filter === 'buy' ? '今日は<br>どれを買う？'
       : filter === 'eat' ? '今日は<br>なに食べる？'
       : '今日は<br>どれにする？';
}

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
    el.className = 'card' + (item.photo ? ' has-photo' : '');
    el.style.setProperty('--c1', c1);
    el.style.setProperty('--c2', c2);
    if (item.photo) el.style.backgroundImage = `url(${item.photo})`;
    el.dataset.i = i;
    el.innerHTML =
      `<span class="card-kind">${kindLabel(item.kind)}</span>
       <button type="button" class="card-edit" aria-label="このカードを編集">
         <svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/></svg>
       </button>
       ${item.photo ? '' : `<div class="card-emoji">${item.emoji || '✨'}</div>`}
       <div class="card-foot">
         <div class="card-name"></div>
         <div class="card-note"></div>
       </div>`;
    $('.card-name', el).textContent = item.name;
    $('.card-note', el).textContent = item.note || '';
    $('.card-edit', el).addEventListener('click', ev => {
      ev.stopPropagation();
      if (dragMoved) return;
      SFX.unlock(); FX.light();
      openSheet(item.id, 'deck');
    });
    el.addEventListener('click', () => {
      if (dragMoved) return;
      if (i !== index) { index = i; layout(); FX.swipe(); }
    });
    fan.appendChild(el);
    cardEls.push(el);
  });

  dotsBox.innerHTML = list.slice(0, 12)
    .map((_, i) => `<span class="dot${i === index ? ' is-on' : ''}"></span>`).join('');

  $('#head-icon').textContent = filter === 'buy' ? '🛍️' : filter === 'eat' ? '🍽️' : '🎁';
  headTitle.innerHTML = titleText();

  layout();
}

/* 引っぱるほど強くなる震え */
let shakeAmp = 0, shakeRAF = 0;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function startShake() {
  if (shakeRAF || reduceMotion) return;
  const step = () => {
    if (!drag || drag.axis !== 'y') { shakeRAF = 0; return; }
    layout(index, drag.y || 0);
    shakeRAF = requestAnimationFrame(step);
  };
  shakeRAF = requestAnimationFrame(step);
}
function stopShake() {
  if (shakeRAF) cancelAnimationFrame(shakeRAF);
  shakeRAF = 0;
  shakeAmp = 0;
}

/* 連続的なファン配置（frac は小数でもよい） */
function layout(frac = index, dropY = 0) {
  const w = cardEls[0]?.offsetWidth || 180;
  cardEls.forEach((el, i) => {
    const d  = i - frac;
    const ad = Math.abs(d);
    if (ad > 2.6) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; return; }
    const x   = Math.sign(d) * w * (0.80 * Math.min(ad, 1) + 0.52 * Math.max(0, ad - 1));
    const rot = Math.max(-22, Math.min(22, d * 11));
    const sc  = 1 - 0.07 * Math.min(ad, 2);
    const y   = (i === index ? dropY : 0) + Math.min(ad, 2) * 6;
    el.style.opacity = ad <= 1 ? '1' : String(Math.max(0, 1 - (ad - 1) * 0.55));
    el.style.pointerEvents = 'auto';
    el.style.zIndex = String(10 - Math.round(ad * 2));
    let jx = 0, jy = 0, jr = 0;
    if (i === index && shakeAmp > 0.05) {
      jx = (Math.random() * 2 - 1) * shakeAmp;
      jy = (Math.random() * 2 - 1) * shakeAmp * .8;
      jr = (Math.random() * 2 - 1) * shakeAmp * .22;
    }
    const fy = i === index ? ' + var(--fy, 0px)' : '';
    const tilt = i === index ? ' rotateY(var(--ry, 0deg)) rotateX(var(--rx, 0deg))' : '';
    el.style.transform =
      `translate3d(${x + jx}px, calc(${y + jy}px${fy}), 0) ` +
      `rotate(${rot + jr}deg)${tilt} scale(${sc})`;
    el.classList.toggle('is-center', Math.abs(d) < 0.5);
  });
  $$('.dot', dotsBox).forEach((d, i) => d.classList.toggle('is-on', i === index));
}

window.addEventListener('resize', () => layout());

/* ============================================================
   ジェスチャー（左右＝切り替え / 下＝引っぱって決定）
   ============================================================ */
let drag = null, dragMoved = false;
const THRESHOLD = () => Math.min(150, Math.max(92, stage.clientHeight * 0.26));
const DETENT = 24;   // この距離ごとに「コツッ」と刻む

stage.addEventListener('pointerdown', e => {
  SFX.unlock();
  if (e.target.closest('.card-edit')) return;
  if (!visible().length) return;
  const card = e.target.closest('.card');
  if (!card) return;
  drag = {
    x0: e.clientX, y0: e.clientY, axis: null, id: e.pointerId,
    cardIndex: Number(card.dataset.i),
    fromCenter: Number(card.dataset.i) === index, step: 0, hot: false,
  };
  dragMoved = false;
  cardEls.forEach(el => el.classList.remove('is-springing'));
  cardEls[index]?.classList.add('is-pressed');   // 押している間は縁を消す
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;

  if (!drag.axis) {
    if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
    drag.axis = (Math.abs(dy) > Math.abs(dx) * 1.1 && dy > 0 && drag.fromCenter) ? 'y' : 'x';
    cardEls.forEach(el => el.classList.add('is-dragging'));
    dragMoved = true;
    if (drag.axis === 'y') { setPulling(true); FX.light(); hidePeek(); }
  }

  if (drag.axis === 'x') {
    const w = cardEls[0]?.offsetWidth || 180;
    const max = visible().length - 1;
    const frac = Math.max(-0.4, Math.min(max + 0.4, index - dx / (w * 0.95)));
    layout(frac);
    return;
  }

  /* ---- 下に引っぱる ---- */
  const T = THRESHOLD();
  const raw = Math.max(0, dy);
  // しきい値までは指に 1:1。そこから先はゴムが張るように重くなる。
  const y = raw <= T ? raw : T + (1 - Math.exp(-(raw - T) / 130)) * 88;
  const hot = raw > T;

  // 引っぱるほど大きく震える（しきい値を超えるとさらに強く）
  const prog = raw / T;
  shakeAmp = prog < .14 ? 0 : Math.min(5.2, Math.pow(prog - .14, 1.5) * 3.6);
  drag.y = y;
  startShake();
  layout(index, y);

  // 引っぱっている途中の刻み
  const step = Math.floor(Math.min(raw, T) / DETENT);
  if (step !== drag.step) { const up = step > drag.step; drag.step = step; if (!hot && up) FX.tick(step); }

  if (hot !== drag.hot) {
    drag.hot = hot;
    hot ? FX.thud() : FX.tick(drag.step);
    setHot(hot);
  }
});

function hidePeek() {
  if (!peekEl.classList.contains('is-on')) return;
  peekEl.classList.remove('is-on');
  peekEl.classList.add('is-out');
}

function setPulling(on) {
  const c = cardEls[index];
  if (c) c.classList.toggle('is-pulled', on);
  slotEl?.classList.toggle('is-on', on);
  dropzone.classList.toggle('is-pulling', on);
  if (!on) setHot(false);
}
function setHot(on) {
  dropzone.classList.toggle('is-hot', on);
  headTitle.classList.toggle('is-hot', on);
  headTitle.innerHTML = on ? 'はなして<br>決定！' : titleText();
  hint.textContent = on ? 'はなすと決まります' : '下にスライドして決定';
}

function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const d = drag; drag = null;
  stopShake();
  cardEls.forEach(el => el.classList.remove('is-dragging', 'is-pressed'));

  if (!d.axis || !e) {
    setPulling(false);
    // 動かさずに離した＝タップ。横のカードなら、それを中央に持ってくる
    if (e && d.cardIndex !== index) { index = d.cardIndex; FX.swipe(); }
    layout();
    return;
  }
  const dx = e.clientX - d.x0;
  const dy = e.clientY - d.y0;

  if (d.axis === 'x') {
    const max = visible().length - 1;
    const before = index;
    if (Math.abs(dx) > 48) index = Math.max(0, Math.min(max, index + (dx < 0 ? 1 : -1)));
    layout();
    if (index !== before) FX.swipe();
  } else if (dy > THRESHOLD()) {
    decide();
  } else {
    // 手を離すと、ばねで元の位置へ戻る
    const c = cardEls[index];
    if (c) {
      c.classList.add('is-springing');
      setTimeout(() => c.classList.remove('is-springing'), 560);
    }
    setPulling(false);
    layout();
    FX.spring();
  }
  setTimeout(() => { dragMoved = false; }, 60);
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', () => endDrag(null));

/* ============================================================
   決定 → 「決めています…」 → 結果
   ============================================================ */
function decide() {
  const item = visible()[index];
  if (!item) return;
  pending = item;
  stopShake();
  FX.ok();

  const c = cardEls[index];
  if (c) {
    c.classList.remove('is-dragging');
    c.style.transition = 'transform .34s cubic-bezier(.4,0,.8,.3)';
    c.style.transform += ' translateY(46vh)';
  }
  $('#deck-screen').classList.add('is-leaving');

  setTimeout(() => {
    $('#activating').hidden = false;
    SFX.wait();
    setPulling(false);
    setTimeout(showResult, 1400);
  }, 300);
}

function showResult() {
  $('#activating').hidden = true;
  const [c1, c2] = paletteOf(pending);
  const card = $('#result-card');
  card.style.setProperty('--c1', c1);
  card.style.setProperty('--c2', c2);
  card.classList.toggle('has-photo', !!pending.photo);
  card.style.backgroundImage = pending.photo ? `url(${pending.photo})` : '';
  card.innerHTML = pending.photo
    ? `<div class="k">${kindLabel(pending.kind)}</div>`
    : `<div class="e">${pending.emoji || '✨'}</div><div class="k">${kindLabel(pending.kind)}</div>`;
  $('#result-title').textContent = pending.name;
  $('#result-sub').textContent = pending.note
    || (pending.kind === 'eat' ? 'これを食べよう。' : 'これを買おう。');
  show('result-screen');
  SFX.sparkle();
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
    x: W / 2 + (Math.random() - .5) * W * .5,
    y: H * .42 + (Math.random() - .5) * 60,
    vx: (Math.random() - .5) * 7,
    vy: -5 - Math.random() * 8,
    s: 5 + Math.random() * 6,
    r: Math.random() * Math.PI,
    vr: (Math.random() - .5) * .3,
    c: cols[(Math.random() * cols.length) | 0],
  }));

  let t = 0;
  (function frame() {
    ctx.clearRect(0, 0, W, H);
    t++;
    P.forEach(p => {
      p.vy += .28; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vx *= .995;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - t / 150);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .6);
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
  $$('.screen').forEach(s => s.classList.remove('is-active', 'is-enter', 'is-leaving'));
  document.getElementById(id).classList.add('is-active', 'is-enter');
}
const backToDeck = () => { show('deck-screen'); renderDeck(); };

$('#btn-result-close').onclick = backToDeck;
$('#btn-redo').onclick = backToDeck;
$('#btn-done').onclick = () => {
  state.history.unshift({
    id: uid(), name: pending.name, kind: pending.kind, emoji: pending.emoji,
    photo: pending.photo, note: pending.note, at: Date.now(),
  });
  state.history = state.history.slice(0, 60);
  save();
  toast(`「${pending.name}」に決定！`);
  backToDeck();
};

/* ---------- 音のオン・オフ ---------- */
const ICON_ON  = '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
const btnSound = $('#btn-sound');
function paintSound() {
  btnSound.innerHTML = soundOn ? ICON_ON : ICON_OFF;
  btnSound.classList.toggle('is-off', !soundOn);
}
btnSound.onclick = () => {
  SFX.unlock();
  soundOn = !soundOn;
  state.sound = soundOn;
  save();
  paintSound();
  paintSettings();
  if (soundOn) { SFX.tick(3); toast('音をオンにしました'); }
  else toast('音をオフにしました');
};
paintSound();

/* 実際の指のタップで switch が切り替わると、iOS が「コツッ」を鳴らす。
   iOS 26.5 以降はコードから鳴らせないので、ここだけは本物のタップに乗せる。 */
['btn-done', 'btn-haptic-test'].forEach(id => {
  document.getElementById(id)?.addEventListener('click', e => {
    if (!hapticOn) e.preventDefault();   // 既定動作を止めると切り替わらない＝鳴らない
  }, true);
});

/* ---------- 設定（音・振動） ---------- */
const togSound  = $('#set-sound');
const togHaptic = $('#set-haptic');

function paintSettings() {
  togSound.classList.toggle('is-on', soundOn);
  togSound.setAttribute('aria-checked', String(soundOn));
  togHaptic.classList.toggle('is-on', hapticOn);
  togHaptic.setAttribute('aria-checked', String(hapticOn));
  $('#set-note').textContent = Haptics.nativeVibrate
    ? 'この端末は振動に対応しています。引っぱる途中も決定も振動します。'
    : 'iPhone には Web ページから振動させる機能がありません。'
      + 'iOS 26.5 以降は、指で直接タップしたときだけ OS の「コツッ」を借りられます。'
      + '「ためす」と「これにする」は振動しますが、カードを引っぱっている最中は'
      + 'どうやっても振動できません（その分は効果音で補っています）。'
      + '鳴らないときは 設定 → サウンドと触覚 → システム触覚 を確認してください。';
  paintSound();
}

togSound.onclick  = () => { SFX.unlock(); soundOn  = !soundOn;  state.sound  = soundOn;  save(); paintSettings(); if (soundOn) SFX.tick(3); };
togHaptic.onclick = () => { hapticOn = !hapticOn; state.haptic = hapticOn; save(); paintSettings(); if (hapticOn) Haptics.test(); };
$('#btn-haptic-test').onclick = () => {
  Haptics.test();          // Android はこちらで鳴る
  SFX.unlock(); SFX.thud();
  toast(hapticOn ? 'ブルッとしましたか？' : '振動がオフです');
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
$('#btn-manage').onclick = () => { renderList(); paintSettings(); show('manage-screen'); };
$('#btn-manage-close').onclick = backToDeck;
$('#btn-add').onclick = () => openSheet(null);
$('#btn-empty-add').onclick = () => { renderList(); paintSettings(); show('manage-screen'); openSheet(null, 'list'); };

function renderList() {
  const box = $('#item-rows');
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
      `${it.photo ? `<span class="row-thumb" style="background-image:url(${it.photo})"></span>`
                  : `<span class="row-e">${it.emoji || '✨'}</span>`}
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

/* 写真を選ぶ */
const fileInput = $('#f-file');
$('#photo-pick').onclick = () => fileInput.click();
$('#photo-clear').onclick = () => { draftPhoto = null; paintPhotoField(); };

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  const box = $('#photo-pick');
  box.classList.add('is-busy');
  try {
    draftPhoto = await processPhoto(file);
  } catch (_) {
    toast('この写真は読み込めませんでした');
  } finally {
    box.classList.remove('is-busy');
    paintPhotoField();
  }
});

function paintPhotoField() {
  const box = $('#photo-pick');
  box.classList.toggle('has-photo', !!draftPhoto);
  box.style.backgroundImage = draftPhoto ? `url(${draftPhoto.photo})` : '';
  $('#photo-pick-label').innerHTML = draftPhoto
    ? '写真を変える'
    : '＋ 写真を選ぶ<small>動画みたいな見た目に自動で加工します</small>';
  $('#photo-clear').hidden = !draftPhoto;
  $('#emoji-field').hidden = !!draftPhoto;
}

function openSheet(id, from = 'list') {
  editingId = id;
  sheetFrom = from;
  const it = id ? state.items.find(x => x.id === id) : null;
  $('#sheet-title').textContent = it ? '候補を編集' : '候補を追加';
  $('#f-name').value = it?.name || '';
  $('#f-note').value = it?.note || '';
  pickedKind  = it?.kind  || 'eat';
  pickedEmoji = it?.emoji || EMOJIS[0];
  draftPhoto  = it?.photo ? { photo: it.photo, tone: it.tone } : null;
  $$('.seg-btn', $('#f-kind')).forEach(x => x.classList.toggle('is-on', x.dataset.kind === pickedKind));
  $$('.emoji-btn').forEach(x => x.classList.toggle('is-on', x.dataset.e === pickedEmoji));
  paintPhotoField();
  $('#btn-delete').hidden = !it;
  sheet.hidden = false;
}
function closeSheet() { sheet.hidden = true; editingId = null; draftPhoto = null; }
function afterSheet() { sheetFrom === 'deck' ? renderDeck() : renderList(); }
$('#sheet-backdrop').onclick = closeSheet;

$('#sheet-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  if (!name) return;
  const data = {
    name, kind: pickedKind, emoji: pickedEmoji, note: $('#f-note').value.trim(),
    photo: draftPhoto?.photo || null, tone: draftPhoto?.tone || null,
  };
  const snapshot = JSON.stringify(state);
  const adding = !editingId;
  if (adding) state.items.push({ id: uid(), ...data });
  else Object.assign(state.items.find(x => x.id === editingId), data);
  if (!save()) { state = JSON.parse(snapshot); soundOn = state.sound !== false; afterSheet(); return; }
  closeSheet(); afterSheet();
  toast(adding ? `「${name}」を追加しました` : '保存しました');
});

$('#btn-delete').onclick = () => {
  state.items = state.items.filter(x => x.id !== editingId);
  save(); const from = sheetFrom; closeSheet(); sheetFrom = from; afterSheet();
  toast('削除しました');
};

/* ============================================================
   履歴
   ============================================================ */
$('#btn-history').onclick = () => { renderHistory(); show('history-screen'); };
$('#btn-history-close').onclick = backToDeck;
$('#btn-history-clear').onclick = () => {
  if (!state.history.length) return;
  state.history = []; save(); renderHistory(); toast('記録を消しました');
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
      `${h.photo ? `<span class="row-thumb" style="background-image:url(${h.photo})"></span>`
                 : `<span class="row-e">${h.emoji || '✨'}</span>`}
       <div class="row-main"><div class="row-name"></div>
         <div class="row-sub">${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</div>
       </div>
       <span class="row-tag">${kindLabel(h.kind)}</span>`;
    $('.row-name', row).textContent = h.name;
    box.appendChild(row);
  });
}

/* ============================================================
   ひょっこり出るキャラと、入れ替わる一言
   ============================================================ */
const PEEKS = ['🐥','🐸','🐙','🦊','🐼','👻','🐧','🦉','🐰','🍀'];
const QUIPS = [
  'どれを選んでも正解',
  '迷ったら、えいやで決める',
  '考えすぎなくていい',
  '今日の気分を信じる',
  'そういう日もある',
  '決めたらもう迷わない',
];

const peekEl = $('#peek');
const quipEl = $('#quip');
let peekTimer = 0, quipTimer = 0, quipIdx = -1;

const deckVisible = () =>
  $('#deck-screen').classList.contains('is-active') &&
  document.visibilityState === 'visible';

function doPeek() {
  const c = cardEls[index];
  if (reduceMotion || !c || drag || !deckVisible()) return;
  const w = c.offsetWidth, h = c.offsetHeight;
  const side = Math.random() < .5 ? -1 : 1;
  $('span', peekEl).textContent = PEEKS[(Math.random() * PEEKS.length) | 0];
  peekEl.style.transform = `translate(${side * w * .46}px, ${h * .30}px)`;
  peekEl.classList.remove('is-out');
  peekEl.classList.add('is-on');
  setTimeout(() => {
    peekEl.classList.remove('is-on');
    peekEl.classList.add('is-out');
  }, 2600);
}
function schedulePeek() {
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { doPeek(); schedulePeek(); }, 7000 + Math.random() * 5000);
}

function nextQuip() {
  if (!quipEl) return;
  let i;
  do { i = (Math.random() * QUIPS.length) | 0; } while (QUIPS.length > 1 && i === quipIdx);
  quipIdx = i;
  quipEl.classList.add('is-fading');
  setTimeout(() => {
    quipEl.textContent = QUIPS[quipIdx];
    quipEl.classList.remove('is-fading');
  }, 450);
}
function scheduleQuip() {
  clearInterval(quipTimer);
  quipTimer = setInterval(() => { if (deckVisible()) nextQuip(); }, 6500);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') schedulePeek();
  else clearTimeout(peekTimer);
});

/* ---------- トースト ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2000);
}

/* ---------- キーボード（PC確認用） ---------- */
window.addEventListener('keydown', e => {
  if (!$('#deck-screen').classList.contains('is-active') || !sheet.hidden) return;
  const max = visible().length - 1;
  if (e.key === 'ArrowRight') { index = Math.min(max, index + 1); layout(); }
  if (e.key === 'ArrowLeft')  { index = Math.max(0, index - 1);  layout(); }
  if (e.key === 'ArrowDown' || e.key === 'Enter') decide();
});

/* ---------- 起動 ---------- */
paintSettings();
renderDeck();
quipEl.textContent = QUIPS[quipIdx = (Math.random() * QUIPS.length) | 0];
scheduleQuip();
schedulePeek();
})();
