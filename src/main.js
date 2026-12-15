import './styles.css';
import { ic } from './icons.js';
import { configured, photoBackend, config, useEmulators } from './firebase.js';
import * as api from './api.js';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const H = 3600e3, D = 24 * H;
const LKEY = 'plantcheck-ui-v2'; // device-only UI preferences (no business data)
const phone = $('#phone'), scr = $('#screen'), scr2 = $('#screen2'), nav = $('#nav'), sheet = $('#sheet'), pn = $('#pn'), toastEl = $('#toast');

const S = {
  boot: true, user: null, me: null, areas: [], history: [], issues: [], drafts: {},
  loaded: { areas: false, history: false }, fromCache: false, online: navigator.onLine,
  screen: 'login', tab: 'home', authMode: 'login', busy: false,
  filter: 'all', hf: 'all', who: 'all', q: '', cur: null, last: null, rec: null,
  read: [], notif: true, pv: false, uploads: {},
};
try { const v = JSON.parse(localStorage.getItem(LKEY) || 'null'); if (v) Object.assign(S, { read: v.read || [], notif: v.notif !== false, pv: !!v.pv }); } catch (e) { }
const savePrefs = () => { try { localStorage.setItem(LKEY, JSON.stringify({ read: S.read.slice(-200), notif: S.notif, pv: S.pv })); } catch (e) { } };

const AM = () => Object.fromEntries(S.areas.map(a => [a.id, a]));
const isSup = () => S.me?.role === 'supervisor';
function shiftOf(t) { const h = new Date(t).getHours(); return h >= 6 && h < 14 ? 'กะ A' : h >= 14 && h < 22 ? 'กะ B' : 'กะ C'; }
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const tm = t => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
const dLong = t => new Date(t).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dShort = t => new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
function dayLabel(t) { const n = new Date(); n.setHours(0, 0, 0, 0); const d = new Date(t); d.setHours(0, 0, 0, 0); const k = Math.round((n - d) / D); return k === 0 ? 'วันนี้' : k === 1 ? 'เมื่อวาน' : new Date(t).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' }); }
const scCol = s => s >= 90 ? 'var(--ok)' : s >= 75 ? 'var(--warn)' : 'var(--bad)';
function ring(p, size, w, col, bg = '#e6edf8') { const r = (size - w) / 2, c = 2 * Math.PI * r; return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${bg}" stroke-width="${w}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, p))}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`; }
const initials = n => { const p = String(n || '?').trim().split(/\s+/); return esc((p[0]?.[0] || '?') + (p[1]?.[0] || '')); };
const errMsg = e => {
  const c = e?.code || '';
  const m = {
    'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'auth/wrong-password': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'auth/user-not-found': 'ไม่พบบัญชีผู้ใช้นี้',
    'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง', 'auth/email-already-in-use': 'อีเมลนี้มีบัญชีอยู่แล้ว', 'auth/weak-password': 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร',
    'auth/too-many-requests': 'ลองหลายครั้งเกินไป กรุณารอสักครู่', 'auth/network-request-failed': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้',
    'auth/operation-not-allowed': 'ยังไม่ได้เปิดใช้ Email/Password ใน Firebase Authentication',
    'permission-denied': 'ไม่มีสิทธิ์ดำเนินการนี้', 'storage/unauthorized': 'ไม่มีสิทธิ์อัปโหลดรูปภาพ', 'unavailable': 'เชื่อมต่อฐานข้อมูลไม่ได้ชั่วคราว',
  };
  return m[c] || (e?.message || 'เกิดข้อผิดพลาด');
};

function lastOf(id) { return S.history.filter(r => r.area === id).sort((a, b) => b.t - a.t)[0]; }
function status(id) { const l = lastOf(id), now = Date.now(); if (l && sameDay(l.t, now)) return 'done'; if (!l || now - l.t > 2 * D) return 'over'; return 'wait'; }
function draftCount(id) { const d = S.drafts[id]; return d ? Object.keys(d.ans || {}).length : 0; }
function getDraft(id) { const d = S.drafts[id] || (S.drafts[id] = {}); d.ans ||= {}; d.notes ||= {}; d.photos ||= {}; return d; }

function alerts() {
  const out = [];
  S.areas.filter(a => status(a.id) === 'over').forEach(a => { const l = lastOf(a.id); out.push({ id: 'ov-' + a.id + '-' + (l ? l.t : 0), k: 'warn', title: 'เกินกำหนดตรวจ: ' + a.name, body: 'ตรวจครั้งล่าสุด ' + (l ? dayLabel(l.t) + ' ' + tm(l.t) : 'ยังไม่เคยตรวจ'), act: 'start', arg: a.id }); });
  S.issues.forEach(i => out.push({ id: 'is-' + i.id, k: 'bad', title: 'ปัญหารอแก้ไข · ' + i.areaName, body: i.text + (i.note ? ' — ' + i.note : ''), act: 'issue', arg: i.id }));
  return out;
}
const unread = () => alerts().filter(a => !S.read.includes(a.id)).length;

/* ---------- toast / sheet ---------- */
let tT, scanT;
function toast(msg, icon = 'check') { toastEl.innerHTML = ic(icon, 20) + '<span>' + esc(msg) + '</span>'; toastEl.classList.add('show'); clearTimeout(tT); tT = setTimeout(() => toastEl.classList.remove('show'), 2600); }
function openSheet(h) { pn.innerHTML = '<div class="grab"></div>' + h; sheet.classList.add('show'); hydratePhotos(pn); }
function closeSheet() { sheet.classList.remove('show'); if (scanT) clearTimeout(scanT); if (unsubRecIssues) { unsubRecIssues(); unsubRecIssues = null; } }

// <img data-p='{"fs":".."}'> placeholders are resolved to real URLs (Storage URL or Firestore data URL)
function photoTag(p, cls = '') { return `<img class="${cls}" alt="รูปประกอบ" data-p="${esc(JSON.stringify(p))}" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">`; }
function hydratePhotos(root) {
  root.querySelectorAll('img[data-p]').forEach(async im => {
    try { const p = JSON.parse(im.dataset.p); const u = await api.photoURL(p); if (u) im.src = u; im.removeAttribute('data-p'); } catch (e) { }
  });
}

function go(screen, opts = {}) {
  S.screen = screen; if (['home', 'history', 'alerts', 'profile'].includes(screen)) S.tab = screen;
  Object.assign(S, opts); closeSheet(); render(true);
}

/* ---------- screens ---------- */
function vLoginHero() {
  return `<div class="hero">
  <div class="brand"><b>${ic('check', 20, 2.6)}</b>PlantCheck</div>
  <h1>ตรวจความเรียบร้อย<br>ภายในโรงงาน</h1>
  <p>บันทึกผล 5ส ความปลอดภัย และสุขอนามัยในทุกพื้นที่</p>
  <svg class="art" viewBox="0 0 340 150" aria-hidden="true">
   <defs><linearGradient id="mt" x1="0" x2="1"><stop offset="0" stop-color="#e9f0fb"/><stop offset="1" stop-color="#9fb6dc"/></linearGradient></defs>
   <circle cx="270" cy="38" r="26" fill="#fff" opacity=".25"/><circle cx="270" cy="38" r="15" fill="#fff" opacity=".85"/>
   <path d="M0 120 Q60 96 120 112 T240 104 T340 110 V150 H0z" fill="#fff" opacity=".18"/>
   <g fill="#fff" opacity=".28"><rect x="12" y="70" width="24" height="60" rx="3"/><rect x="40" y="58" width="24" height="72" rx="3"/></g>
   <g><rect x="78" y="40" width="30" height="96" fill="url(#mt)"/><path d="M78 40q15-18 30 0z" fill="#eef4fd"/><rect x="100" y="40" width="8" height="96" fill="#7f9bc9"/>
   <rect x="112" y="48" width="30" height="88" fill="url(#mt)"/><path d="M112 48q15-18 30 0z" fill="#eef4fd"/><rect x="134" y="48" width="8" height="88" fill="#7f9bc9"/>
   <path d="M84 70h18M84 96h18M118 76h18M118 102h18" stroke="#7f9bc9" stroke-width="2"/></g>
   <rect x="150" y="14" width="16" height="122" fill="#d8e3f5"/><rect x="160" y="14" width="6" height="122" fill="#8fa8d2"/><path d="M150 14h16l-8-8z" fill="#eef4fd"/>
   <path d="M108 30 158 22M142 34 158 22" stroke="#fff" stroke-width="3"/>
   <path d="M170 136V78l28-16v16l28-16v16l28-16v74z" fill="#f3f7fd"/><path d="M170 136V78l28-16v74z" fill="#dbe6f6" opacity=".6"/>
   <g fill="#e2639e"><rect x="180" y="96" width="10" height="10" rx="2"/><rect x="208" y="96" width="10" height="10" rx="2"/><rect x="236" y="96" width="10" height="10" rx="2"/></g>
   <rect x="204" y="116" width="18" height="20" fill="#3f8fe0"/>
   <rect x="268" y="56" width="10" height="80" fill="#d8e3f5"/><rect x="274" y="56" width="4" height="80" fill="#8fa8d2"/>
   <path d="M273 50c-6-8 4-12 0-20 10 6 6 14 0 20z" fill="#fff" opacity=".7"/>
   <path d="M0 136h340" stroke="#fff" stroke-width="2" opacity=".6"/>
   <g fill="#1d5a9e"><rect x="290" y="118" width="40" height="14" rx="3"/><rect x="314" y="108" width="16" height="12" rx="2"/></g>
   <g fill="#fdecf4"><circle cx="298" cy="134" r="4"/><circle cx="322" cy="134" r="4"/></g>
  </svg></div>`;
}
function vLoginForm() {
  if (!configured) return `<div class="lform"><h3 style="margin:0;color:var(--navy)">ยังไม่ได้เชื่อมต่อ Firebase</h3>
    <p class="s" style="margin:0;color:var(--mut);font-size:14px">ผู้ดูแลระบบต้องตั้งค่า Environment Variables ต่อไปนี้ใน Vercel (หรือไฟล์ .env) แล้ว Deploy ใหม่</p>
    <pre style="background:var(--soft);border-radius:12px;padding:12px;font-size:13px;overflow:auto;margin:0">VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID</pre><p class="note">ดูรายละเอียดใน README.md</p></div>`;
  if (S.boot) return `<div class="lform" style="align-items:center;justify-content:center"><span class="spin" style="border-color:#e6edf8;border-top-color:var(--pink);width:32px;height:32px"></span><p class="note" style="margin:8px 0 0">กำลังเชื่อมต่อ…</p></div>`;
  const reg = S.authMode === 'register';
  return `<form class="lform" id="lform" novalidate>
   ${reg ? `<div class="fld"><label for="rname">ชื่อ-นามสกุล</label><div class="inp">${ic('user', 20)}<input id="rname" autocomplete="name" placeholder="ชื่อ นามสกุล" maxlength="80"></div></div>
   <div class="fld"><label for="remp">รหัสพนักงาน</label><div class="inp">${ic('id', 20)}<input id="remp" placeholder="เช่น EMP-1024" maxlength="30"></div></div>` : ''}
   <div class="fld"><label for="email">อีเมล</label><div class="inp" id="iemail">${ic('id', 20)}<input id="email" type="email" inputmode="email" autocomplete="username" placeholder="name@company.com"></div></div>
   <div class="fld"><label for="pw">รหัสผ่าน</label><div class="inp" id="ipw">${ic('lock', 20)}<input id="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${reg ? 'อย่างน้อย 6 ตัวอักษร' : 'รหัสผ่าน'}"><button type="button" class="ibtn l" data-act="eye" aria-label="แสดงรหัสผ่าน" style="width:36px;height:36px;background:none">${ic('eye', 20)}</button></div></div>
   ${reg ? '' : `<div class="row"><span></span><button type="button" class="link" data-act="forgot">ลืมรหัสผ่าน?</button></div>`}
   <button class="btn" id="lbtn" type="submit">${reg ? 'สร้างบัญชีและเข้าสู่ระบบ' : 'เข้าสู่ระบบ'}</button>
   <button type="button" class="link" data-act="authmode" style="align-self:center">${reg ? 'มีบัญชีแล้ว? เข้าสู่ระบบ' : 'ยังไม่มีบัญชี? สมัครใช้งาน'}</button>
   <p class="note">${useEmulators ? 'โหมดทดสอบ (Firebase Emulator)' : 'ข้อมูลจัดเก็บบน Firebase Cloud'}</p>
  </form>`;
}
const vLogin = () => `<div class="login">${vLoginHero()}${vLoginForm()}</div>`;

function vLoading(t = 'กำลังโหลดข้อมูลจาก Cloud…') { return `<div class="scrl"><div class="side"><div class="ph0"><span class="spin" style="border-color:#e6edf8;border-top-color:var(--pink);width:32px;height:32px"></span>${t}</div></div></div>`; }

function vHome() {
  const now = Date.now(), A = S.areas, done = A.filter(a => status(a.id) === 'done').length;
  const today = S.history.filter(r => sameDay(r.t, now));
  const defects = today.reduce((s, r) => s + r.fail, 0);
  const avg = today.length ? Math.round(today.reduce((s, r) => s + r.score, 0) / today.length) : 0;
  const u = unread(), me = S.me || {};
  const sel = id => isDuo() && S.cur === id && ['checklist', 'result'].includes(S.screen) ? 'sel' : '';
  let body;
  if (!S.loaded.areas) body = '<div class="empty">กำลังโหลดพื้นที่ตรวจสอบ…</div>';
  else if (!A.length) body = `<div class="empty"><b style="color:var(--navy)">ยังไม่มีพื้นที่ตรวจสอบในระบบ</b><br>${isSup()
    ? `ติดตั้งพื้นที่และ Checklist มาตรฐาน 8 พื้นที่ เพื่อเริ่มใช้งาน<br><br><button class="btn" data-act="seed">ติดตั้งข้อมูลเริ่มต้น</button>`
    : 'กรุณาแจ้งหัวหน้างานให้ตั้งค่าพื้นที่และ Checklist'}</div>`;
  else {
    let list = A.map(a => ({ a, st: status(a.id), l: lastOf(a.id), d: draftCount(a.id) }));
    if (S.filter === 'wait') list = list.filter(x => x.st !== 'done');
    if (S.filter === 'done') list = list.filter(x => x.st === 'done');
    const order = { over: 0, wait: 1, done: 2 }; list.sort((x, y) => order[x.st] - order[y.st]);
    body = list.map(({ a, st, l, d }) => {
      const pill = d && st !== 'done' ? `<span class="pill p-blue">ร่าง ${d}/${a.items.length}</span>` : st === 'done' ? '<span class="pill p-ok">ตรวจแล้ว</span>' : st === 'over' ? '<span class="pill p-bad">เกินกำหนด</span>' : '<span class="pill p-warn">รอตรวจ</span>';
      return `<button class="card ${sel(a.id)}" data-act="start" data-arg="${esc(a.id)}"><span class="tile">${ic(a.icon || 'doc', 24)}</span><span class="t"><b>${esc(a.name)}</b><small>${esc(a.en || '')} · โซน ${esc(a.zone || '-')} · ${a.items.length} รายการ</small>${pill}</span>
     ${l ? `<span class="sc"><b style="color:${scCol(l.score)}">${l.score}%</b><small>${sameDay(l.t, now) ? tm(l.t) : dShort(l.t)}</small></span>` : ''}<span class="chev">${ic('right', 20)}</span></button>`;
    }).join('') || '<div class="empty">ไม่มีพื้นที่ในหมวดนี้</div>';
  }
  const net = !S.online ? '<span class="pill" style="background:rgba(255,255,255,.25);color:#fff">ออฟไลน์ · จะซิงก์อัตโนมัติ</span>' : '';
  return `<div class="scrl"><div class="top"><div class="row">
    <div><small>${esc(dLong(now))}</small><h2>สวัสดี, คุณ${esc((me.name || '').split(' ')[0])}</h2><small>${shiftOf(now)}${me.dept ? ' · ' + esc(me.dept) : ''}</small> ${net}</div>
    <button class="ibtn" data-act="tab" data-arg="alerts" aria-label="การแจ้งเตือน">${ic('bell')}${u ? `<span class="dot">${u}</span>` : ''}</button></div></div>
   <div class="sum"><div class="ringwrap">${ring(A.length ? done / A.length : 0, 104, 11, 'var(--pink)', '#fdecf4')}<span><div>${done}/${A.length}<small>พื้นที่วันนี้</small></div></span></div>
    <div class="kv"><div>รอตรวจ<b>${A.length - done}</b></div><div>ข้อบกพร่องวันนี้<b style="color:${defects ? 'var(--bad)' : 'var(--ink)'}">${defects}</b></div><div>คะแนนเฉลี่ย<b>${today.length ? avg + '%' : '–'}</b></div></div></div>
   <div class="sec"><h3>พื้นที่ตรวจสอบ</h3><span>${A.length} พื้นที่</span></div>
   <div class="chips">${[['all', 'ทั้งหมด'], ['wait', 'รอตรวจ'], ['done', 'ตรวจแล้ว']].map(([k, l]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-act="filter" data-arg="${k}">${l}</button>`).join('')}</div>
   <div class="list">${body}</div>
  </div>`;
}

function vChecklist() {
  const a = AM()[S.cur]; if (!a) return vLoading();
  const cats = [...new Set(a.items.map(x => x.cat))];
  let body = '';
  cats.forEach((c, ci) => {
    const its = a.items.map((x, i) => ({ x, i })).filter(o => o.x.cat === c);
    body += `<div class="cat-h" id="cat${ci}">${esc(c)}<span>${its.length} รายการ</span></div>` + its.map(o => itemHTML(a, o.i)).join('');
  });
  return `<div class="chead"><div class="row"><button class="ibtn" data-act="back" aria-label="ย้อนกลับ">${ic('back')}</button>
   <div class="ttl"><b>${esc(a.name)}</b><small>โซน ${esc(a.zone || '-')} · ${shiftOf(Date.now())} · ${esc(S.me?.name || '')}</small></div>
   <button class="ibtn" data-act="cmenu" aria-label="ตัวเลือกเพิ่มเติม">${ic('dots')}</button></div>
   <div class="prog"><div><i id="pbar"></i></div><span id="ptxt"></span></div></div>
   <div class="cats">${cats.map((c, ci) => `<button class="chip" data-act="jump" data-arg="cat${ci}">${esc(c)}</button>`).join('')}</div>
   <div class="scrl" id="clist">${body}<div style="height:16px"></div></div>
   <div class="cfoot"><div class="cnt"><span style="color:var(--ok)"><b id="cp">0</b>ผ่าน</span><span style="color:var(--bad)"><b id="cf">0</b>ไม่ผ่าน</span><span><b id="cl">0</b>เหลือ</span></div>
   <button class="btn" data-act="submit" id="sbtn">ส่งผลตรวจ</button></div>`;
}
function itemHTML(a, i) {
  const d = getDraft(a.id), v = d.ans[i], note = d.notes[i] || '', ph = d.photos[i] || [], up = S.uploads[a.id + ':' + i] || 0;
  return `<div class="item ${v || ''}" id="it${i}"><div class="q"><em>${i + 1}</em><span>${esc(a.items[i].text)}</span></div>
  <div class="seg" role="group" aria-label="ผลการตรวจข้อ ${i + 1}">
   <button class="pass ${v === 'pass' ? 'on' : ''}" data-act="ans" data-arg="${i}" data-v="pass" aria-pressed="${v === 'pass'}">${ic('check', 18, 2.4)}ผ่าน</button>
   <button class="fail ${v === 'fail' ? 'on' : ''}" data-act="ans" data-arg="${i}" data-v="fail" aria-pressed="${v === 'fail'}">${ic('x', 18, 2.4)}ไม่ผ่าน</button>
   <button class="na ${v === 'na' ? 'on' : ''}" data-act="ans" data-arg="${i}" data-v="na" aria-pressed="${v === 'na'}">${ic('na', 18, 2.4)}N/A</button></div>
  ${v === 'fail' ? `<div class="def"><textarea id="n${i}" data-note="${i}" maxlength="1000" placeholder="ระบุรายละเอียดข้อบกพร่อง และสิ่งที่ต้องแก้ไข">${esc(note)}</textarea>
   <div class="ph">${ph.length < 6 ? `<label>${ic('cam', 20)}แนบรูปภาพ<input type="file" accept="image/*" data-photo="${i}"></label>` : ''}${ph.map((p, k) => `<button class="thumb" data-act="viewdraft" data-arg="${i}" data-k="${k}" aria-label="ดูรูป">${photoTag(p)}</button>`).join('')}${up ? `<span class="upl-sp"><span class="spin"></span></span>`.repeat(up) : ''}</div></div>` : ''}</div>`;
}
function refreshItem(i) { const a = AM()[S.cur], el = $('#it' + i); if (a && el) { el.outerHTML = itemHTML(a, i); hydratePhotos($('#it' + i)); } }
function updProg() {
  const a = AM()[S.cur]; if (!a || !$('#pbar')) return; const d = getDraft(a.id), n = a.items.length, vals = Object.values(d.ans);
  const p = vals.filter(v => v === 'pass').length, f = vals.filter(v => v === 'fail').length, done = vals.length;
  $('#pbar').style.width = (done / n * 100) + '%'; $('#ptxt').textContent = done + '/' + n + ' รายการ';
  $('#cp').textContent = p; $('#cf').textContent = f; $('#cl').textContent = n - done;
  $('#sbtn').classList.toggle('ghost', done < n);
}

function vResult() {
  const r = S.history.find(x => x.id === S.last);
  if (!r) return vLoading('กำลังบันทึกผลขึ้น Cloud…');
  return `<div class="scrl"><div class="res">
   <div class="bigring">${ring(r.score / 100, 150, 14, scCol(r.score))}<span><div style="color:${scCol(r.score)}">${r.score}%<small>คะแนนรวม</small></div></span></div>
   <h2>บันทึกผลการตรวจแล้ว</h2><p>${esc(r.areaName)} · ${tm(r.t)} · ${r.shift}</p>
   <p style="margin-top:6px"><span class="pill ${r.pending ? 'p-warn' : 'p-ok'}" id="syncpill">${r.pending ? 'รอซิงก์ขึ้น Cloud' : 'ซิงก์ขึ้น Cloud แล้ว'}</span></p>
   <div class="c3"><div class="p-ok"><b>${r.pass}</b>ผ่าน</div><div class="p-bad"><b>${r.fail}</b>ไม่ผ่าน</div><div style="background:var(--soft);color:var(--mut)"><b>${r.na}</b>N/A</div></div>
   ${r.fail ? `<div class="dl"><h4>ต้องแก้ไข (Corrective action)</h4>${r.fails.map(f => `<div><b>${esc(f.t)}</b><small>${esc(f.n)}</small>${f.photos.length ? `<span class="pgal">${f.photos.map(p => `<button class="thumb" data-act="viewp" data-p="${esc(JSON.stringify(p))}">${photoTag(p)}</button>`).join('')}</span>` : ''}</div>`).join('')}</div>` : '<p style="margin-bottom:18px">ไม่พบข้อบกพร่องในการตรวจครั้งนี้</p>'}
   <div class="stackbtn"><button class="btn" data-act="tab" data-arg="home">กลับหน้าแรก</button><button class="btn ghost" data-act="tab" data-arg="history">ดูประวัติการตรวจ</button></div>
  </div></div>`;
}

function vHistory() {
  const now = Date.now();
  const all = S.who === 'me' ? S.history.filter(r => r.uid === S.user?.uid) : S.history;
  const wk = all.filter(r => now - r.t < 7 * D);
  const avg = wk.length ? Math.round(wk.reduce((s, r) => s + r.score, 0) / wk.length) : 0;
  const def = wk.reduce((s, r) => s + r.fail, 0);
  const days = [...Array(7)].map((_, i) => { const t = now - (6 - i) * D; const rs = all.filter(r => sameDay(r.t, t)); return { t, n: rs.length }; });
  const mx = Math.max(1, ...days.map(d => d.n));
  let rs = [...all].sort((a, b) => b.t - a.t);
  if (S.hf === 'ok') rs = rs.filter(r => !r.fail); if (S.hf === 'bad') rs = rs.filter(r => r.fail);
  const q = S.q.trim().toLowerCase();
  if (q) rs = rs.filter(r => ((r.areaName || '') + (AM()[r.area]?.en || '') + (r.by || '') + r.fails.map(f => f.t + f.n).join('')).toLowerCase().includes(q));
  let g = '', last = '';
  rs.forEach(r => {
    const l = dayLabel(r.t); if (l !== last) { g += `<div class="grp">${l}</div>`; last = l; }
    const a = AM()[r.area] || {};
    g += `<button class="card ${S.screen === 'rec' && S.rec === r.id ? 'sel' : ''}" data-act="rec" data-arg="${esc(r.id)}"><span class="tile">${ic(a.icon || 'doc', 24)}</span><span class="t"><b>${esc(r.areaName)}</b><small>${tm(r.t)} · ${r.shift} · ${esc(r.by)}</small>${r.fail ? `<span class="pill p-bad">ข้อบกพร่อง ${r.fail}</span>` : '<span class="pill p-ok">ผ่านทั้งหมด</span>'}</span>
    <span class="sc"><b style="color:${scCol(r.score)}">${r.score}%</b><small>${r.pass}/${r.total - r.na}</small></span></button>`;
  });
  const empty = !S.loaded.history ? 'กำลังโหลดประวัติจาก Cloud…' : S.history.length ? 'ไม่พบรายการที่ตรงกับเงื่อนไข' : 'ยังไม่มีประวัติการตรวจ เริ่มตรวจพื้นที่แรกได้จากหน้าแรก';
  return `<div class="hdr"><h2>ประวัติการตรวจ</h2></div>
  <div class="scrl" id="hscr">
   <div class="stats3"><div><b>${wk.length}</b><small>ครั้ง · 7 วัน</small></div><div><b>${wk.length ? avg + '%' : '–'}</b><small>คะแนนเฉลี่ย</small></div><div><b style="color:var(--bad)">${def}</b><small>ข้อบกพร่อง</small></div></div>
   <div class="bars" aria-label="จำนวนการตรวจรายวัน 7 วันล่าสุด">${days.map((d, i) => `<div title="${d.n} ครั้ง"><i class="${i < 6 ? 'lo' : ''}" style="height:${d.n / mx * 100}%"></i><small>${i === 6 ? 'วันนี้' : new Date(d.t).toLocaleDateString('th-TH', { weekday: 'narrow' })}</small></div>`).join('')}</div>
   <div class="search"><div class="inp">${ic('search', 20)}<input id="hq" type="search" placeholder="ค้นหาพื้นที่ ผู้ตรวจ หรือข้อบกพร่อง" value="${esc(S.q)}"></div></div>
   <div class="chips">${[['all', 'ทั้งหมด'], ['ok', 'ผ่านทั้งหมด'], ['bad', 'มีข้อบกพร่อง']].map(([k, l]) => `<button class="chip ${S.hf === k ? 'on' : ''}" data-act="hf" data-arg="${k}">${l}</button>`).join('')}<button class="chip ${S.who === 'me' ? 'on' : ''}" data-act="who">เฉพาะของฉัน</button></div>
   <div class="list" id="hlist">${g || `<div class="empty">${empty}</div>`}</div>
  </div>`;
}

function vAlerts() {
  const al = alerts();
  const col = { warn: ['p-warn', 'warn'], bad: ['p-bad', 'x'], info: ['p-blue', 'info'] };
  return `<div class="hdr"><h2>แจ้งเตือน</h2>${al.length ? '<button class="link" data-act="readall">อ่านทั้งหมด</button>' : ''}</div>
  <div class="scrl"><div class="list">${al.map(x => `<button class="al ${S.read.includes(x.id) ? '' : 'unread'}" data-act="alert" data-arg="${esc(x.id)}"><span class="tile ${col[x.k][0]}">${ic(col[x.k][1], 20)}</span><span class="t"><b>${esc(x.title)}</b><small>${esc(x.body)}</small></span></button>`).join('') || '<div class="empty">ไม่มีการแจ้งเตือน ทุกพื้นที่เรียบร้อย</div>'}</div></div>`;
}

function avInner() { const m = S.me || {}; return m.avatar ? `<img src="${esc(m.avatar)}" alt="รูปโปรไฟล์">` : initials(m.name); }
function vProfile() {
  const now = Date.now(), me = S.me || {}, mine = S.history.filter(r => r.uid === S.user?.uid && now - r.t < 30 * D);
  const avg = mine.length ? Math.round(mine.reduce((s, r) => s + r.score, 0) / mine.length) : 0;
  return `<div class="hdr"><h2>โปรไฟล์</h2></div><div class="scrl">
  <div class="pcard"><button class="avb" data-act="avatar" aria-label="เปลี่ยนรูปโปรไฟล์"><div class="av">${avInner()}</div><span class="cb">${ic('cam', 15, 2.2)}</span></button><div><b>${esc(me.name)}</b><small>${esc(me.empId || 'ยังไม่ระบุรหัสพนักงาน')} · ${isSup() ? 'หัวหน้างาน (Supervisor)' : 'ผู้ตรวจ (Inspector)'}</small><small>${esc(me.email || S.user?.email || '')}</small></div></div>
  <div class="stats3" style="padding-top:12px"><div><b>${mine.length}</b><small>ตรวจ 30 วัน</small></div><div><b>${mine.length ? avg + '%' : '–'}</b><small>คะแนนเฉลี่ย</small></div><div><b>${S.areas.length}</b><small>พื้นที่ในระบบ</small></div></div>
  <div class="menu">
   <button data-act="pinfo"><span class="mi">${ic('user', 20)}</span><span>ข้อมูลส่วนตัว</span><span class="chev">${ic('right', 18)}</span></button>
   <button data-act="notif"><span class="mi">${ic('bell', 20)}</span><span>การแจ้งเตือนงานตรวจ</span><span class="sw ${S.notif ? 'on' : ''}"></span></button>
   <button data-act="about"><span class="mi">${ic('doc', 20)}</span><span>เกี่ยวกับแอปและการเชื่อมต่อ</span><small>v2.0</small></button></div>
  <div class="menu">
   ${isSup() ? `<button data-act="seedask"><span class="mi">${ic('refresh', 20)}</span><span>ติดตั้ง/อัปเดต Checklist มาตรฐาน</span></button>` : ''}
   <button class="red" data-act="logout"><span class="mi">${ic('out', 20)}</span><span>ออกจากระบบ</span></button></div>
  <p class="note" style="padding:0 16px 20px">ข้อมูลทั้งหมดจัดเก็บบน Firebase · ${esc(config.projectId || '')}</p></div>`;
}

function renderNav() {
  const u = unread(), t = S.tab;
  const b = (k, icon, l, dot) => `<button class="${t === k ? 'on' : ''}" data-act="tab" data-arg="${k}" aria-label="${l}"${t === k ? ' aria-current="page"' : ''}>${ic(icon, 24)}${l}${dot ? `<span class="dot">${dot}</span>` : ''}</button>`;
  nav.innerHTML = b('home', 'home', 'หน้าแรก') + b('history', 'clock', 'ประวัติ') + `<button data-act="quick" aria-label="เริ่มตรวจด่วน"><span class="fab">${ic('scan', 26)}</span></button>` + b('alerts', 'bell', 'แจ้งเตือน', u) + b('profile', 'user', 'โปรไฟล์');
}

const V = { login: vLogin, home: vHome, checklist: vChecklist, result: vResult, history: vHistory, alerts: vAlerts, profile: vProfile };
function isDuo() { return phone.classList.contains('duo'); }
const anim1 = el => { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); };
let lastL = '';
function render(anim) {
  const duo = isDuo();
  if (!duo && S.screen === 'rec') S.screen = S.tab;
  const s = S.screen, full = !duo && ['login', 'checklist', 'result'].includes(s);
  phone.classList.toggle('full', full);
  const navyTop = duo || ['login', 'home', 'checklist'].includes(s);
  phone.style.setProperty('--sbg', navyTop ? 'var(--grad)' : '#fff'); phone.style.setProperty('--sbc', navyTop ? '#fff' : 'var(--ink)');
  // keep the checklist scroll position across live re-renders
  const keep = $('#clist')?.scrollTop, keepH = $('#hscr')?.scrollTop;
  if (!duo) {
    scr.innerHTML = V[s](); scr2.innerHTML = '';
    if (anim) anim1(scr);
    nav.hidden = full; if (!full) renderNav();
  } else {
    const L = s === 'login' ? 'login' : S.tab;
    scr.innerHTML = s === 'login' ? `<div class="login">${vLoginHero()}</div>` : V[S.tab]();
    scr2.innerHTML = s === 'login' ? `<div class="login lr">${vLoginForm()}</div>` : ['checklist', 'result'].includes(s) ? V[s]() : s === 'rec' ? vRecPane() : vSide();
    if (anim) { if (L !== lastL) anim1(scr); anim1(scr2); }
    lastL = L;
    nav.hidden = s === 'login'; if (s !== 'login') renderNav();
  }
  if (s === 'checklist') updProg();
  if (!anim && keep != null && $('#clist')) $('#clist').scrollTop = keep;
  if (!anim && keepH != null && $('#hscr')) $('#hscr').scrollTop = keepH;
  hydratePhotos(phone);
}
function vSide() {
  const now = Date.now();
  if (S.tab === 'home') {
    const next = S.areas.find(a => status(a.id) === 'over') || S.areas.find(a => status(a.id) !== 'done');
    return `<div class="hdr"><h2>ภาพรวมวันนี้</h2></div><div class="scrl side">
     ${next ? `<button class="btn" data-act="start" data-arg="${esc(next.id)}" style="margin-bottom:16px">${ic('scan', 20)}เริ่มตรวจ ${esc(next.name)}</button>` : ''}
     <div class="sec" style="padding:4px 0 10px"><h3>ปัญหารอแก้ไข</h3><span>${S.issues.length} รายการ</span></div>
     <div class="list" style="padding:0">${S.issues.slice(0, 30).map(i => `<button class="card" data-act="issue" data-arg="${esc(i.id)}"><span class="tile p-bad">${ic('x', 22)}</span><span class="t"><b>${esc(i.areaName)}</b><small>${esc(i.text)}${i.note ? ' — ' + esc(i.note) : ''}</small><small>${dayLabel(i.t)} · ${esc(i.createdByName || '')}</small></span><span class="chev">${ic('right', 18)}</span></button>`).join('') || '<div class="empty">ไม่มีปัญหาค้างแก้ไข</div>'}</div>
     <p class="note" style="margin-top:18px">เลือกพื้นที่ทางซ้ายเพื่อเปิด Checklist ที่หน้าจอนี้</p></div>`;
  }
  if (S.tab === 'history') {
    const wk = S.history.filter(r => now - r.t < 7 * D);
    const rows = S.areas.map(a => { const rs = wk.filter(r => r.area === a.id); return { a, s: rs.length ? Math.round(rs.reduce((x, r) => x + r.score, 0) / rs.length) : null }; });
    return `<div class="hdr"><h2>คะแนนตามพื้นที่</h2></div><div class="scrl side"><p class="note" style="text-align:left;margin:0 0 10px">คะแนนเฉลี่ย 7 วันล่าสุด · แตะรายการทางซ้ายเพื่อดูรายละเอียด</p>
     ${rows.map(x => `<div class="hrow"><span>${esc(x.a.name)}</span><div><i style="width:${x.s || 0}%;background:${x.s == null ? 'transparent' : scCol(x.s)}"></i></div><b style="color:${x.s == null ? 'var(--mut)' : scCol(x.s)}">${x.s == null ? '–' : x.s + '%'}</b></div>`).join('')}</div>`;
  }
  const m = S.tab === 'alerts' ? ['bell', 'แตะการแจ้งเตือนทางซ้าย เพื่อเปิดงานตรวจหรือรายละเอียดที่หน้าจอนี้'] : ['user', 'ตั้งค่าบัญชีและรูปโปรไฟล์ได้จากหน้าจอทางซ้าย'];
  return `<div class="scrl side"><div class="ph0"><span class="tile">${ic(m[0], 34)}</span><b style="color:var(--navy);font-size:18px">PlantCheck</b>${m[1]}</div></div>`;
}
function vRecPane() {
  const r = S.history.find(x => x.id === S.rec); if (!r) return vSide();
  return `<div class="hdr"><h2>รายละเอียดผลตรวจ</h2><button class="ibtn l" data-act="closedet" aria-label="ปิด">${ic('x', 20)}</button></div><div class="scrl side" id="recpane">${recBody(r, true)}</div>`;
}

/* ---------- record detail (issues are loaded live from Firestore) ---------- */
let unsubRecIssues = null, recIssues = [];
function showRec(id) {
  const r = S.history.find(x => x.id === id); if (!r) return;
  if (unsubRecIssues) unsubRecIssues();
  recIssues = [];
  const paint = () => { const host = isDuo() ? $('#recpane') : pn; if (host && (isDuo() ? S.rec === id : sheet.classList.contains('show'))) { host.innerHTML = (isDuo() ? '' : '<div class="grab"></div>') + recBody(r, isDuo()); hydratePhotos(host); } };
  if (isDuo()) { closeSheet(); S.rec = id; S.screen = 'rec'; render(true); } else openSheet(recBody(r, false));
  if (r.fail) unsubRecIssues = api.watchIssuesOf(id, list => { recIssues = list; paint(); });
}
function recBody(r, pane) {
  const a = AM()[r.area];
  const st = f => { const i = recIssues.find(x => x.itemIndex === f.i); if (!i) return ''; return i.status === 'resolved' ? `<span class="pill p-ok">แก้ไขแล้ว${i.resolvedByName ? ' · ' + esc(i.resolvedByName) : ''}</span>${i.resolution ? `<small>${esc(i.resolution)}</small>` : ''}` : `<span class="pill p-warn">รอแก้ไข</span>${isSup() ? ` <button class="link" data-act="issue" data-arg="${esc(i.id)}">ปิดปัญหา</button>` : ''}`; };
  return `<div class="row" style="align-items:flex-start"><div><h3>${esc(r.areaName)}</h3><p class="s">${esc(dLong(r.t))}<br>${tm(r.t)} · ${r.shift} · ผู้ตรวจ ${esc(r.by)}</p></div>
   <div style="position:relative;flex:none">${ring(r.score / 100, 76, 8, scCol(r.score))}<b style="position:absolute;inset:0;display:grid;place-items:center;color:${scCol(r.score)}">${r.score}%</b></div></div>
   <div class="c3" style="margin-top:4px"><div class="p-ok"><b>${r.pass}</b>ผ่าน</div><div class="p-bad"><b>${r.fail}</b>ไม่ผ่าน</div><div style="background:var(--soft);color:var(--mut)"><b>${r.na}</b>N/A</div></div>
   ${r.fail ? `<div class="dl"><h4>ข้อบกพร่องที่พบ</h4>${r.fails.map(f => `<div><b>${esc(f.t)}</b><small>${esc(f.c)} · ${esc(f.n)}</small>${f.photos.length ? `<span class="pgal">${f.photos.map(p => `<button class="thumb" data-act="viewp" data-p="${esc(JSON.stringify(p))}">${photoTag(p)}</button>`).join('')}</span>` : ''}<span class="ist">${st(f)}</span></div>`).join('')}</div>` : '<p class="s">ผ่านทุกหัวข้อ ไม่พบข้อบกพร่อง</p>'}
   <div class="stackbtn">${a ? `<button class="btn" data-act="start" data-arg="${esc(a.id)}">ตรวจพื้นที่นี้อีกครั้ง</button>` : ''}<button class="btn ghost" data-act="${pane ? 'closedet' : 'close'}">ปิด</button></div>`;
}
function showIssue(id) {
  const i = S.issues.find(x => x.id === id) || recIssues.find(x => x.id === id); if (!i) { toast('ปัญหานี้ถูกปิดแล้ว', 'info'); return; }
  openSheet(`<h3>${esc(i.areaName)}</h3><p class="s">${esc(i.cat || '')} · พบเมื่อ ${dayLabel(i.t)} ${tm(i.t)} · ${esc(i.createdByName || '')}</p>
   <div class="dl"><div><b>${esc(i.text)}</b><small>${esc(i.note || '')}</small>${(i.photos || []).length ? `<span class="pgal">${i.photos.map(p => `<button class="thumb" data-act="viewp" data-p="${esc(JSON.stringify(p))}">${photoTag(p)}</button>`).join('')}</span>` : ''}</div></div>
   ${i.status === 'open' && isSup() ? `<div class="fld" style="margin-bottom:12px"><label for="resnote" style="font-size:14px;font-weight:600;color:var(--mut)">บันทึกการแก้ไข</label><textarea id="resnote" class="ta" maxlength="500" placeholder="เช่น เปลี่ยนตะแกรงใหม่แล้ว"></textarea></div>
   <div class="stackbtn"><button class="btn" data-act="resolve" data-arg="${esc(i.id)}">ปิดปัญหา (แก้ไขแล้ว)</button>` : `<p class="s">${i.status === 'open' ? 'หัวหน้างานจะเป็นผู้ปิดปัญหาเมื่อแก้ไขเรียบร้อย' : 'แก้ไขแล้ว'}</p><div class="stackbtn">`}
   ${i.areaId && AM()[i.areaId] ? `<button class="btn ghost" data-act="start" data-arg="${esc(i.areaId)}">ตรวจพื้นที่นี้</button>` : ''}<button class="btn ghost" data-act="close">ปิด</button></div>`);
}
function viewPhoto(p, del) {
  openSheet(`<div class="pview">${photoTag(p)}</div><div class="stackbtn">${del ? `<button class="btn ghost" data-act="rmphoto" data-arg="${del.i}" data-k="${del.k}" style="color:var(--bad)">ลบรูปนี้ออกจากร่าง</button>` : ''}<button class="btn" data-act="close">ปิด</button></div>`);
}

function quick() {
  const pend = S.areas.filter(a => status(a.id) !== 'done');
  openSheet(`<h3>เริ่มตรวจด่วน</h3><p class="s">สแกน QR Code ที่ติดหน้าพื้นที่ หรือเลือกพื้นที่ที่รอตรวจ</p>
  <button class="btn" data-act="doscan">${ic('scan', 20)}สแกน QR ประจำพื้นที่ (จำลอง)</button>
  <div class="sec" style="padding:18px 2px 8px"><h3 style="font-size:16px">รอตรวจ ${pend.length} พื้นที่</h3></div>
  <div class="list" style="padding:0">${pend.map(a => `<button class="card" data-act="start" data-arg="${esc(a.id)}"><span class="tile">${ic(a.icon || 'doc', 22)}</span><span class="t"><b>${esc(a.name)}</b><small>โซน ${esc(a.zone || '-')}</small></span>${status(a.id) === 'over' ? '<span class="pill p-bad">เกินกำหนด</span>' : ''}<span class="chev">${ic('right', 18)}</span></button>`).join('') || '<div class="empty">ตรวจครบทุกพื้นที่แล้ว</div>'}</div>`);
}
function doScan() {
  const pend = S.areas.filter(a => status(a.id) !== 'done'), pick = pend[0] || S.areas[0];
  if (!pick) { toast('ยังไม่มีพื้นที่ในระบบ', 'warn'); return; }
  openSheet(`<h3>กำลังสแกน…</h3><p class="s">จำลองการอ่าน QR Code ของพื้นที่</p><div class="scan"><div class="fr"><div class="ln"></div></div></div><button class="btn ghost" data-act="close">ยกเลิก</button>`);
  scanT = setTimeout(() => { toast('พบพื้นที่: ' + pick.name); startArea(pick.id); }, 1500);
}
function startArea(id) { if (!AM()[id]) return; getDraft(id); go('checklist', { cur: id }); }

/* ---------- drafts: saved to Firestore (debounced) so they follow the user across devices ---------- */
let dT;
function persistDraft(id = S.cur, now = false) {
  clearTimeout(dT);
  const f = () => api.saveDraft(S.user.uid, id, getDraft(id)).catch(e => toast('บันทึกร่างไม่สำเร็จ: ' + errMsg(e), 'warn'));
  if (now) return f(); dT = setTimeout(f, 700);
}

async function submit() {
  if (S.busy) return;
  const a = AM()[S.cur], d = getDraft(a.id), n = a.items.length;
  const miss = a.items.findIndex((_, i) => !d.ans[i]);
  if (miss > -1) { toast('ยังเหลือ ' + (n - Object.keys(d.ans).length) + ' รายการที่ยังไม่ได้ตรวจ', 'warn'); $('#it' + miss).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const noNote = a.items.findIndex((_, i) => d.ans[i] === 'fail' && !(d.notes[i] || '').trim());
  if (noNote > -1) { toast('กรุณาระบุรายละเอียดข้อที่ไม่ผ่าน', 'warn'); const t = $('#n' + noNote); t.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => t.focus(), 350); return; }
  if (Object.values(S.uploads).some(Boolean)) { toast('รอให้อัปโหลดรูปภาพเสร็จก่อน', 'cam'); return; }
  S.busy = true; const b = $('#sbtn'); b.disabled = true; b.innerHTML = '<span class="spin"></span>กำลังบันทึก';
  try {
    clearTimeout(dT);
    const res = await api.submitInspection({ area: { id: a.id, ...a }, draft: d, me: { uid: S.user.uid, name: S.me.name }, shift: shiftOf(Date.now()) });
    delete S.drafts[a.id];
    S.read = S.read.filter(x => !x.startsWith('ov-' + a.id)); savePrefs();
    go('result', { last: res.id });
    res.synced.then(() => { const p = $('#syncpill'); if (p) { p.className = 'pill p-ok'; p.textContent = 'ซิงก์ขึ้น Cloud แล้ว'; } })
      .catch(e => toast('บันทึกขึ้น Cloud ไม่สำเร็จ: ' + errMsg(e), 'warn'));
  } catch (e) { toast('บันทึกไม่สำเร็จ: ' + errMsg(e), 'warn'); b.disabled = false; b.textContent = 'ส่งผลตรวจ'; }
  finally { S.busy = false; }
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, arg = el.dataset.arg;
  switch (act) {
    case 'close': closeSheet(); break;
    case 'eye': { const p = $('#pw'); p.type = p.type === 'password' ? 'text' : 'password'; break; }
    case 'authmode': S.authMode = S.authMode === 'login' ? 'register' : 'login'; render(); break;
    case 'forgot': {
      const em = $('#email').value.trim();
      if (!em) { toast('กรอกอีเมลก่อน แล้วกด "ลืมรหัสผ่าน?" อีกครั้ง', 'info'); $('#email').focus(); break; }
      try { await api.resetPassword(em); toast('ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลแล้ว', 'check'); } catch (er) { toast(errMsg(er), 'warn'); }
      break;
    }
    case 'tab': go(arg); break;
    case 'closedet': go(S.tab); break;
    case 'pv': S.pv = arg === '1'; savePrefs(); layout(true); break;
    case 'filter': S.filter = arg; render(); break;
    case 'hf': S.hf = arg; render(); break;
    case 'who': S.who = S.who === 'me' ? 'all' : 'me'; render(); break;
    case 'start': startArea(arg); break;
    case 'rec': showRec(arg); break;
    case 'issue': showIssue(arg); break;
    case 'resolve': {
      el.disabled = true;
      try { await api.resolveIssue(arg, { uid: S.user.uid, name: S.me.name }, $('#resnote')?.value); closeSheet(); toast('ปิดปัญหาเรียบร้อย'); }
      catch (er) { el.disabled = false; toast(errMsg(er), 'warn'); }
      break;
    }
    case 'viewp': viewPhoto(JSON.parse(el.dataset.p)); break;
    case 'viewdraft': { const i = +arg, k = +el.dataset.k; viewPhoto(getDraft(S.cur).photos[i][k], { i, k }); break; }
    case 'rmphoto': { const i = +arg, k = +el.dataset.k, d = getDraft(S.cur); d.photos[i].splice(k, 1); closeSheet(); refreshItem(i); persistDraft(S.cur, true); break; }
    case 'quick': quick(); break;
    case 'doscan': doScan(); break;
    case 'back': { const c = draftCount(S.cur); persistDraft(S.cur, true); go(S.tab); if (c) toast('บันทึกร่างไว้บน Cloud แล้ว ' + c + ' รายการ'); break; }
    case 'jump': { const t = document.getElementById(arg), box = $('#clist'); box.scrollTo({ top: t.offsetTop - box.offsetTop - 4, behavior: 'smooth' }); break; }
    case 'ans': {
      const i = +arg, d = getDraft(S.cur), v = el.dataset.v;
      if (d.ans[i] === v) delete d.ans[i]; else d.ans[i] = v;
      refreshItem(i); updProg(); persistDraft();
      if (d.ans[i] === 'fail') setTimeout(() => { const t = $('#n' + i); t && t.focus({ preventScroll: true }); }, 50);
      break;
    }
    case 'cmenu': openSheet(`<h3>ตัวเลือก</h3><p class="s">${esc(AM()[S.cur].name)}</p><div class="stackbtn"><button class="btn ghost" data-act="allpass">ทำเครื่องหมายข้อที่เหลือว่าผ่าน</button><button class="btn ghost" data-act="clear" style="color:var(--bad)">ล้างคำตอบทั้งหมด</button><button class="btn" data-act="close">ปิด</button></div>`); break;
    case 'allpass': { const a = AM()[S.cur], d = getDraft(a.id); let k = 0; a.items.forEach((_, i) => { if (!d.ans[i]) { d.ans[i] = 'pass'; k++; } }); closeSheet(); render(); persistDraft(a.id, true); toast(k ? 'ทำเครื่องหมายผ่านเพิ่ม ' + k + ' รายการ' : 'ตรวจครบทุกข้อแล้ว'); break; }
    case 'clear': S.drafts[S.cur] = { ans: {}, notes: {}, photos: {} }; closeSheet(); render(); api.clearDraft(S.user.uid, S.cur); toast('ล้างคำตอบแล้ว', 'refresh'); break;
    case 'submit': submit(); break;
    case 'readall': S.read = alerts().map(a => a.id); savePrefs(); render(); toast('อ่านทั้งหมดแล้ว'); break;
    case 'alert': {
      const x = alerts().find(a => a.id === arg); if (!x) break; if (!S.read.includes(x.id)) S.read.push(x.id); savePrefs();
      if (x.act === 'start') startArea(x.arg); else if (x.act === 'issue') { render(); showIssue(x.arg); }
      break;
    }
    case 'notif': S.notif = !S.notif; savePrefs(); render(); toast(S.notif ? 'เปิดการแจ้งเตือนแล้ว' : 'ปิดการแจ้งเตือนแล้ว', 'bell'); break;
    case 'pinfo': {
      const m = S.me || {};
      openSheet(`<h3>ข้อมูลส่วนตัว</h3><p class="s">บันทึกลง Firebase และใช้แสดงชื่อในผลการตรวจ</p>
      <form id="pform" class="pf" novalidate>
       <div class="fld"><label for="pname">ชื่อ-นามสกุล</label><div class="inp"><input id="pname" maxlength="80" value="${esc(m.name)}"></div></div>
       <div class="fld"><label for="pemp">รหัสพนักงาน</label><div class="inp"><input id="pemp" maxlength="30" value="${esc(m.empId || '')}"></div></div>
       <div class="fld"><label for="pdept">สังกัด</label><div class="inp"><input id="pdept" maxlength="80" value="${esc(m.dept || '')}" placeholder="เช่น ฝ่ายผลิต สาย 1"></div></div>
       <div class="fld"><label>อีเมล · สิทธิ์</label><p class="s" style="margin:0">${esc(m.email || '')} · ${isSup() ? 'หัวหน้างาน' : 'ผู้ตรวจ'}</p></div>
       <div class="stackbtn"><button class="btn" type="submit">บันทึก</button><button class="btn ghost" type="button" data-act="close">ยกเลิก</button></div></form>`);
      break;
    }
    case 'about': openSheet(`<h3>PlantCheck</h3><p class="s">ระบบตรวจความเรียบร้อยภายในโรงงาน ข้อมูลผู้ใช้ พื้นที่ Checklist ผลตรวจ และปัญหาที่พบ จัดเก็บบน Cloud Firestore</p>
      <div class="menu" style="margin:0 0 14px">${[['Firebase project', config.projectId || '-'], ['ที่เก็บรูปภาพ', photoBackend === 'storage' ? 'Firebase Cloud Storage' : 'Cloud Firestore (บีบอัด)'], ['สถานะเครือข่าย', S.online ? 'ออนไลน์' : 'ออฟไลน์'], ['โหมด', useEmulators ? 'Emulator (ทดสอบ)' : 'Production']].map(([k, v]) => `<button data-act="close"><span>${k}</span><small>${esc(v)}</small></button>`).join('')}</div><button class="btn" data-act="close">ปิด</button>`); break;
    case 'avatar': avSheet(); break;
    case 'avdel': try { await api.removeAvatar(S.user.uid); closeSheet(); toast('ลบรูปโปรไฟล์แล้ว', 'refresh'); } catch (er) { toast(errMsg(er), 'warn'); } break;
    case 'seed': case 'doseed': {
      el.disabled = true; el.innerHTML = '<span class="spin"></span>กำลังติดตั้ง';
      try { await api.seedAreas(); closeSheet(); toast('ติดตั้งพื้นที่และ Checklist แล้ว'); } catch (er) { el.disabled = false; el.textContent = 'ลองอีกครั้ง'; toast(errMsg(er), 'warn'); }
      break;
    }
    case 'seedask': openSheet(`<h3>ติดตั้ง/อัปเดต Checklist มาตรฐาน?</h3><p class="s">เขียนทับพื้นที่ 8 พื้นที่มาตรฐานด้วยหัวข้อ Checklist ล่าสุด ประวัติการตรวจเดิมไม่ถูกลบ</p><div class="stackbtn"><button class="btn" data-act="doseed">ติดตั้ง/อัปเดต</button><button class="btn ghost" data-act="close">ยกเลิก</button></div>`); break;
    case 'logout': openSheet(`<h3>ออกจากระบบ?</h3><p class="s">ร่างการตรวจที่ยังไม่ส่งถูกเก็บไว้บน Cloud และจะกลับมาเมื่อเข้าสู่ระบบอีกครั้ง</p><div class="stackbtn"><button class="btn red" data-act="dologout">ออกจากระบบ</button><button class="btn ghost" data-act="close">ยกเลิก</button></div>`); break;
    case 'dologout': if (S.cur) await persistDraft(S.cur, true); closeSheet(); await api.logout(); break;
  }
});

function avSheet() {
  openSheet(`<h3>รูปโปรไฟล์</h3><p class="s">เลือกรูปจากเครื่อง ระบบจะครอปเป็นสี่เหลี่ยมและอัปโหลดขึ้น Cloud</p>
  <div class="prev">${avInner()}</div>
  <div class="stackbtn"><label class="btn upl" id="avlbl">${ic('cam', 20)}${S.me?.avatar ? 'เปลี่ยนรูป' : 'เพิ่มรูปโปรไฟล์'}<input type="file" accept="image/*" id="avfile"></label>
  ${S.me?.avatar ? '<button class="btn ghost" data-act="avdel" style="color:var(--bad)">ลบรูปโปรไฟล์</button>' : ''}
  <button class="btn ghost" data-act="close">ยกเลิก</button></div>`);
}

document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'pform') {
    const name = $('#pname').value.trim(); if (!name) { toast('กรุณากรอกชื่อ', 'warn'); return; }
    try { await api.updateMyProfile(S.user.uid, { name, empId: $('#pemp').value.trim(), dept: $('#pdept').value.trim() }); closeSheet(); toast('บันทึกข้อมูลแล้ว'); } catch (er) { toast(errMsg(er), 'warn'); }
    return;
  }
  if (e.target.id !== 'lform') return;
  const reg = S.authMode === 'register', em = $('#email').value.trim(), pw = $('#pw').value;
  $('#iemail').classList.toggle('err', !em); $('#ipw').classList.toggle('err', !pw);
  if (!em || !pw) { toast('กรุณากรอกอีเมลและรหัสผ่าน', 'warn'); return; }
  const name = reg ? $('#rname').value.trim() : '';
  if (reg && !name) { toast('กรุณากรอกชื่อ-นามสกุล', 'warn'); return; }
  const b = $('#lbtn'); b.disabled = true; b.innerHTML = '<span class="spin"></span>' + (reg ? 'กำลังสร้างบัญชี' : 'กำลังเข้าสู่ระบบ');
  try {
    if (reg) { S.registering = true; try { await api.register({ name, empId: $('#remp').value.trim(), dept: '', email: em, pw }); } finally { S.registering = false; } }
    else await api.login(em, pw);
  } catch (er) { toast(errMsg(er), 'warn'); b.disabled = false; b.textContent = reg ? 'สร้างบัญชีและเข้าสู่ระบบ' : 'เข้าสู่ระบบ'; }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.note != null) { getDraft(S.cur).notes[t.dataset.note] = t.value; persistDraft(); }
  if (t.id === 'hq') { S.q = t.value; const pos = t.selectionStart; render(); const n = $('#hq'); n.focus(); n.setSelectionRange(pos, pos); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'avfile' && t.files[0]) {
    const l = $('#avlbl'); if (l) l.innerHTML = '<span class="spin"></span>กำลังอัปโหลด';
    try { await api.uploadAvatar(S.user.uid, t.files[0]); closeSheet(); toast('อัปเดตรูปโปรไฟล์แล้ว', 'cam'); } catch (er) { toast('อัปโหลดไม่สำเร็จ: ' + errMsg(er), 'warn'); closeSheet(); }
    return;
  }
  if (t.dataset.photo == null || !t.files[0]) return;
  const i = +t.dataset.photo, area = S.cur, key = area + ':' + i, file = t.files[0];
  S.uploads[key] = (S.uploads[key] || 0) + 1; refreshItem(i);
  try {
    const p = await api.uploadPhoto(S.user.uid, file);
    const d = getDraft(area); (d.photos[i] = d.photos[i] || []).push(p);
    persistDraft(area, true); toast('อัปโหลดรูปภาพขึ้น Cloud แล้ว', 'cam');
  } catch (er) { toast('อัปโหลดไม่สำเร็จ: ' + errMsg(er), 'warn'); }
  finally { S.uploads[key]--; if (S.cur === area && S.screen === 'checklist') refreshItem(i); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
addEventListener('online', () => { S.online = true; if (S.screen === 'home') render(); });
addEventListener('offline', () => { S.online = false; if (S.screen === 'home') render(); });

/* ---------- live data subscriptions ---------- */
let subs = [];
const stopSubs = () => { subs.forEach(u => u && u()); subs = []; };
let rT;
function liveRender() {
  // Re-render on live updates, except while typing in the checklist (state there is local until saved)
  clearTimeout(rT); rT = setTimeout(() => {
    if (sheet.classList.contains('show') && !['home', 'history', 'alerts', 'profile'].includes(S.screen)) return;
    if (S.screen === 'checklist') { updProg(); return; }
    const a = document.activeElement; if (a && a.id === 'hq') return;
    render();
  }, 60);
}
function startSubs(uid) {
  stopSubs();
  const fail = what => e => { console.error(what, e); toast('โหลด' + what + 'ไม่สำเร็จ: ' + errMsg(e), 'warn'); };
  subs.push(api.watchProfile(uid, me => {
    if (!me) { if (!S.registering) api.createProfile(S.user).catch(fail('โปรไฟล์')); return; }
    const first = !S.me; S.me = me;
    if (first) { S.screen = 'home'; S.tab = 'home'; render(true); startData(uid); } else liveRender();
  }, fail('โปรไฟล์')));
}
// Live listener that re-subscribes a few times if the first attempt is refused (e.g. right after sign-up)
function live(what, start, tries = 4) {
  let unsub = null, n = 0;
  const run = () => { unsub = start(e => { if (++n < tries && S.user) setTimeout(run, 1200 * n); else fail2(what)(e); }); };
  run();
  return () => unsub && unsub();
}
function startData(uid) {
  subs.push(live('พื้นที่', err => api.watchAreas(a => { S.areas = a; S.loaded.areas = true; liveRender(); }, err)));
  subs.push(live('ประวัติ', err => api.watchInspections(60, (h, fromCache) => { S.history = h; S.loaded.history = true; S.fromCache = fromCache; liveRender(); }, err)));
  subs.push(live('ปัญหา', err => api.watchIssues(list => { S.issues = list; liveRender(); }, err)));
  subs.push(api.watchDrafts(uid, d => {
    // merge: keep local unsaved edits of the open checklist
    for (const k in d) if (!(k === S.cur && S.screen === 'checklist')) S.drafts[k] = d[k];
    for (const k in S.drafts) if (!(k in d) && !(k === S.cur && S.screen === 'checklist')) delete S.drafts[k];
    liveRender();
  }));
}
const fail2 = what => e => { console.error(what, e); toast('โหลด' + what + 'ไม่สำเร็จ: ' + errMsg(e), 'warn'); };

if (configured) {
  api.onAuth(user => {
    S.boot = false; S.user = user;
    if (!user) { stopSubs(); Object.assign(S, { me: null, areas: [], history: [], issues: [], drafts: {}, loaded: { areas: false, history: false }, screen: 'login', tab: 'home', cur: null }); render(true); return; }
    startSubs(user.uid);
  });
} else S.boot = false;

/* ---------- layout: phone frame on desktop, full-screen on phones, two panes on fold/duo ---------- */
function layout(force) {
  const seg = matchMedia('(horizontal-viewport-segments: 2)').matches;
  const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  const dev = seg || !fine || innerWidth <= 500;
  const duo = seg || (dev ? innerWidth >= 600 : S.pv);
  const was = isDuo();
  document.documentElement.classList.toggle('dev', dev);
  phone.classList.toggle('duo', duo); phone.classList.toggle('pv', duo && !dev);
  document.querySelectorAll('#mode button').forEach(b => b.classList.toggle('on', (b.dataset.arg === '1') === S.pv));
  phone.style.transform = '';
  if (!dev) { const k = Math.min(1, (innerWidth - 32) / phone.offsetWidth); if (k < 1) phone.style.transform = `scale(${k})`; }
  if (force || was !== duo) { closeSheet(); render(true); }
}
addEventListener('resize', () => layout());
function tick() { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
tick(); setInterval(tick, 30e3);
layout();
render();
