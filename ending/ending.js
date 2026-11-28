'use strict';

const byId = id => document.getElementById(id);
const summary = byId('summary');
const award = byId('award');
const broadcast = byId('broadcast');
const replay = byId('replay');
const closing = byId('closing');
let game;
const reader = byId('reader');
const sound = byId('sound');
const live = byId('news-text');

let scene = 'summary';
let muted = false;
let awardOpened = 0;
let soundContext;
let fanfareGain;
let frame = 0;
let elapsed = 0;
let lastTick = 0;
let useAudioClock = false;
let openingAnnounced = false;
let reportAnnounced = false;
let newsGeneration = 0;

window.openEnding = (record, silent, controls) => {
  game = controls;
  muted = silent;
  setSound();
  const issued = new Date(record.issued);
  byId('date').textContent = issued.getFullYear() + '년 ' + (issued.getMonth() + 1) + '월 ' + issued.getDate() + '일';
  byId('report-heading').textContent = record.heading;
  const body = byId('report-rows');
  for (const [name, note, value, style, minus] of record.rows) {
    const row = body.insertRow();
    if (style === 'total') row.className = 'net';
    if (style === 'total2') row.className = 'balance';
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = name === '관할 내 발생' ? '관할 내 자살 발생' : name;
    if (note) {
      const small = document.createElement('small'); small.textContent = note;
      label.append(' ', small);
    }
    row.append(label);
    const td = row.insertCell(); td.textContent = value;
    if (minus) td.className = 'minus';
  }
  if (record.seen) openAward(false);
  else showSummary();
};
if (window.parent === window) window.location.replace('../');

function showSummary() {
  show('summary'); summary.scrollTop = 0;
  byId('daily-heading').focus({preventScroll:true});
}

function stopFanfare() {
  if (!fanfareGain || !soundContext) return;
  fanfareGain.gain.cancelScheduledValues(soundContext.currentTime);
  fanfareGain.gain.setTargetAtTime(0, soundContext.currentTime, 0.014);
  fanfareGain = null;
}

// Four notes from the game's promotion cue. Only a user action can start it.
function playFanfare() {
  if (muted) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    soundContext ||= new Audio();
    const audio = soundContext;
    void audio.resume().catch(() => {});
    const bus = audio.createGain();
    bus.gain.value = .16;
    bus.connect(audio.destination);
    fanfareGain = bus;
    const start = audio.currentTime + .025;
    const notes = [[523.3, 0, .4], [659.3, .13, .4], [784, .26, .4], [1046.5, .44, 1.1], [784, .44, 1]];
    notes.forEach(([hz, delay, duration], i) => {
      const t = start + delay;
      const osc = audio.createOscillator();
      const env = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.value = hz;
      env.gain.setValueAtTime(.0001, t);
      env.gain.exponentialRampToValueAtTime(i === 4 ? .22 : .42, t + .008);
      env.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(env).connect(bus);
      osc.start(t);
      osc.stop(t + duration + .01);
      osc.onended = () => { osc.disconnect(); env.disconnect(); if (i === 3) bus.disconnect(); };
    });
  } catch { /* captions and document controls remain available */ }
}

function show(next) {
  scene = next;
  document.body.dataset.scene = next;
  summary.hidden = next !== 'summary';
  award.hidden = next !== 'award';
  broadcast.hidden = next !== 'news';
}

function openAward(cue) {
  awardOpened = performance.now();
  show('award');
  award.scrollTop = 0;
  byId('award-heading').focus({preventScroll:true});
  if (cue) playFanfare();
}
byId('confirm').addEventListener('click', () => {
  if (scene !== 'summary' || !game) return;
  game.confirm();
  openAward(true);
});

function setNewsFrame(t) {
  broadcast.classList.toggle('intro-words', t >= .62 && t < 2.1);
  broadcast.classList.toggle('has-picture', t >= 2.04);
  broadcast.classList.toggle('has-headline', t >= 4.05);
  if (t >= .62 && !openingAnnounced) {
    live.textContent = '다음 소식입니다.';
    openingAnnounced = true;
  }
  if (t >= 4.05 && !reportAnnounced) {
    live.textContent = '오늘 오후, 서울의 한 다리에서 흉기 난동이 벌어져 경찰이 출동했습니다.';
    reportAnnounced = true;
  }
  closing.hidden = t < 9.4;
}

function tick(now) {
  if (scene !== 'news' || document.hidden) return;
  if (useAudioClock && !reader.ended && !reader.error && !reader.paused) {
    elapsed = Math.max(elapsed, reader.currentTime);
  } else {
    elapsed += Math.max(0, now - lastTick) / 1000;
  }
  lastTick = now;
  setNewsFrame(elapsed);
  if (elapsed < 9.5) frame = requestAnimationFrame(tick);
}

function playReader() {
  const generation = newsGeneration;
  reader.play().then(() => {
    if (generation !== newsGeneration || scene !== 'news' || document.hidden) return;
    // A delayed media stream joins the caption timeline at the current sentence.
    if (reader.currentTime + .35 < elapsed && Number.isFinite(reader.duration))
      reader.currentTime = Math.min(elapsed, reader.duration);
    useAudioClock = true;
  }).catch(() => { if (generation === newsGeneration) useAudioClock = false; });
}

byId('close').addEventListener('click', () => {
  // A double tap on the report must not dismiss the freshly revealed certificate.
  if (scene !== 'award' || performance.now() - awardOpened < 450) return;
  stopFanfare();
  newsGeneration++;
  elapsed = 0;
  useAudioClock = openingAnnounced = reportAnnounced = false;
  show('news');
  broadcast.setAttribute('tabindex','-1');
  broadcast.focus({preventScroll:true});
  setNewsFrame(0);
  reader.currentTime = 0;
  reader.muted = muted;
  playReader();
  lastTick = performance.now();
  frame = requestAnimationFrame(tick);
});

replay.addEventListener('click', () => {
  if (scene !== 'news' || closing.hidden) return;
  newsGeneration++;
  cancelAnimationFrame(frame);
  reader.pause();
  reader.currentTime = 0;
  live.textContent = '';
  setNewsFrame(0);
  showSummary();
});

byId('return').addEventListener('click', () => {
  if (scene === 'news' && !closing.hidden) game.leave();
});

function setSound() {
  sound.setAttribute('aria-pressed',String(!muted));
  sound.title = muted ? '소리 켜기' : '소리 끄기';
  reader.muted = muted;
  if (muted) stopFanfare();
}
sound.addEventListener('click', () => {
  muted = !muted;
  setSound();
  game.sound(muted);
  if (!muted && scene === 'news' && reader.paused && elapsed < reader.duration) {
    reader.currentTime = elapsed;
    playReader();
  }
});

// Phones may lock or switch apps during either document or the bulletin.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopFanfare();
    cancelAnimationFrame(frame);
    reader.pause();
  } else if (scene === 'news' && elapsed < 9.5) {
    lastTick = performance.now();
    useAudioClock = false;
    if (!reader.ended && (!Number.isFinite(reader.duration) || elapsed < reader.duration)) playReader();
    frame = requestAnimationFrame(tick);
  }
});

