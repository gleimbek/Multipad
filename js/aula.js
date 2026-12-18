// Modo aula Student/Teacher: el assignment se comparte como .mpaula y las entregas
// se guardan automáticamente en Supabase para su revisión desde el panel docente.
import { $, el, uid, toast, openModal, promptModal, confirmModal, makeZip, readZip, MEDIA_RE, isMediaFile } from './util.js';
import { t } from './i18n.js';
import { db } from './db.js';
import { generateTests, sameTest } from './aula-gen.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './aula-cloud.js';

export const TEST_TYPES = ['exists', 'count', 'text', 'style', 'attr', 'click', 'console', 'noerror', 'source', 'js'];
const FIELDS = {
  exists: ['selector'],
  count: ['selector', 'n'],
  text: ['selector', 'value'],
  style: ['selector', 'prop', 'value'],
  attr: ['selector', 'attr', 'value'],
  click: ['selector', 'target', 'value'],
  console: ['value'],
  noerror: [],
  source: ['value', 'n'],
  js: ['code'],
};
// Campos que se pueden dejar vacíos.
const OPTIONAL = { attr: ['value'], source: ['n'] };
const LIMITS = { title: 200, instructions: 16 * 1024 * 1024, files: 60, media: 60, mediaTotal: 60 * 1024 * 1024, zipTotal: 14.5 * 1024 * 1024, fileName: 100, fileSize: 500000, tests: 60, field: 2000 };
const HASH_KEY = 'aula=';
const INSTR_KEY = 'aula:instructions'; // aparte de la sesión: con imágenes pesan, y la sesión se guarda cada pocos segundos
const ACTIVE_KEY = 'aula:active';
const OPEN_KEY = 'multipad:exercise'; // en sessionStorage: id del ejercicio abierto en esta ventana
const MINE_KEY = 'aula:mine';
const NAME_KEY = 'aula:name';
const CODE_KEY = 'aula:student-code';
const TEACHER_KEY_PREFIX = 'aula:teacher-key:';
// Lo que pertenece a la sesión del alumno y se borra al entregar.
export const SESSION_KEYS = [ACTIVE_KEY, INSTR_KEY, NAME_KEY, CODE_KEY];
const unlockedTeacherKeys = new Map();

let api = null;
const newSubmissionId = () => {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16); (globalThis.crypto?.getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256); }));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
let submitting = false;
export let pausedDocs = []; // archivos de un ejercicio sin entregar que no se reanudó al abrir
let pendingSubmit = null; // intento de entrega en curso (ID estable para reintentos)
let active = null; // { ex, folder, docIds: {name: id}, name, startedAt, activeMs, events: [], lastResults, submittedAt }
let lastCopy = null; // { text, docId }: lo último que se copió desde un editor de Multipad
let allowedExternalPaste = false;
let saveSoon = null;

/* ---------------- utilidades ---------------- */

const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ejercicio';
const cleanName = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, LIMITS.fileName);
const cleanFolder = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 60) || 'Ejercicio';
const normText = (s) => String(s || '').replace(/\r\n?/g, '\n');
const fmtMin = (ms) => (ms > 0 ? Math.max(1, Math.round(ms / 60000)) : 0);
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : '—');

// El servidor responde en español: se traduce al idioma del editor.
const SERVER_ERRORS = [
  [/configurar SUPABASE/i, 'srvNoConfig'], [/Faltan datos/i, 'srvMissing'], [/supera|15 MB/i, 'srvTooBig'],
  [/codificación|ZIP válido/i, 'srvBadZip'], [/guardar el ZIP|registrar la entrega/i, 'srvSaveFail'],
  [/Contraseña docente/i, 'srvBadPassword'], [/consultar las entregas/i, 'srvListFail'],
  [/No se encontró la entrega/i, 'srvNotFound'], [/enlace de descarga/i, 'srvLinkFail'],
];
function serverMessage(raw, status) {
  const hit = raw && SERVER_ERRORS.find(([re]) => re.test(raw));
  return hit ? t('aula.x.' + hit[1]) : t('aula.x.srvStatus', { status });
}

const CLOUD_FUNCTION = `${SUPABASE_URL}/functions/v1/multipad-submissions`;
async function cloudRequest(action, payload = {}) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error(t('aula.x.srvNoConfig'));
  }
  let response;
  try {
    response = await fetch(CLOUD_FUNCTION, {
      method: 'POST',
      // Supabase recomienda enviar la publishable key en apikey.
      // No se envía como Bearer porque no es un JWT de usuario y esta función
      // tiene verify_jwt=false; la contraseña docente se valida dentro de la función.
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ action, ...payload }),
      cache: 'no-store',
    });
  } catch (err) {
    const detail = err?.message || String(err || '');
    throw new Error(t('aula.x.srvOffline', { detail }));
  }
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { error: raw.slice(0, 500) }; }
  if (!response.ok || data.error) {
    const code = response.headers.get('sb-error-code');
    const err = new Error(serverMessage(data.error, response.status) + (code ? ` (${code})` : ''));
    err.status = response.status;
    throw err;
  }
  return data;
}
function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function blobToBase64(blob) {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    return btoa(binary);
  });
}
async function cloudDownload(submissionId, teacherPassword) {
  const result = await cloudRequest('download', { submission_id: submissionId, ...(teacherPassword ? { teacher_password: teacherPassword } : {}) });
  const response = await fetch(result.signed_url);
  if (!response.ok) throw new Error(t('aula.x.zipFail'));
  return await response.blob();
}


function secretPrompt({ title, text, placeholder }) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'password', autocomplete: 'new-password', placeholder: placeholder || t('aula.x.pwPh') });
    let close;
    const done = (value) => { close(); resolve(value); };
    const box = el('form', { class: 'modal', onsubmit: (e) => { e.preventDefault(); done(input.value || null); } },
      el('h2', { text }), el('p', { text: title }), input,
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'btn', text: t('ui.cancel'), onclick: () => done(null) }),
        el('button', { type: 'submit', class: 'btn primary', text: t('ui.ok') })));
    close = openModal(box); input.focus();
  });
}

function b64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function deflate(str) {
  const stream = new Blob([new TextEncoder().encode(str)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// Descomprime con un tope de tamaño, para que un enlace manipulado no llene la memoria.
async function inflate(bytes, max = 8 * 1024 * 1024) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel(); throw new Error('too-big'); }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}
async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function passwordKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function ensureTeacherKey(ex) {
  if (ex.teacherKeyId && ex.teacherPublicKey) {
    if (await db.get(TEACHER_KEY_PREFIX + ex.teacherKeyId)) return true;
    toast(t('aula.x.keyNoBackup'), { timeout: 10000 });
    return false;
  }
  const keyId = uid() + uid() + Date.now().toString(36);
  const pair = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));
  let password = await secretPrompt({ title: t('aula.x.keyCreateText'), text: t('aula.x.keyCreateTitle'), placeholder: t('aula.x.keyCreatePh') });
  if (!password || password.length < 10) { toast(t('aula.x.keyShort')); return false; }
  const again = await secretPrompt({ title: t('aula.x.keyAgainText'), text: t('aula.x.keyAgainTitle'), placeholder: t('aula.x.keyAgainPh') });
  if (again !== password) { toast(t('aula.x.keyMismatch')); return false; }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapping = await passwordKey(password, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapping, new TextEncoder().encode(privateJwk));
  const privateRecord = { salt: b64u(salt), iv: b64u(iv), cipher: b64u(new Uint8Array(cipher)), createdAt: Date.now() };
  await db.set(TEACHER_KEY_PREFIX + keyId, privateRecord);
  unlockedTeacherKeys.set(keyId, pair.privateKey);
  ex.teacherKeyId = keyId;
  ex.teacherPublicKey = publicJwk;
  toast(t('aula.x.keyCreated'));
  return true;
}
async function getTeacherPrivateKey(ex) {
  if (unlockedTeacherKeys.has(ex.teacherKeyId)) return unlockedTeacherKeys.get(ex.teacherKeyId);
  const saved = await db.get(TEACHER_KEY_PREFIX + ex.teacherKeyId);
  if (!saved) throw new Error(t('aula.x.keyMissing'));
  const password = await secretPrompt({ title: t('aula.x.keyUnlockText'), text: t('aula.x.keyUnlockTitle'), placeholder: t('aula.x.keyUnlockPh') });
  if (!password) throw new Error(t('aula.x.keyCancelled'));
  try {
    const key = await passwordKey(password, unb64u(saved.salt));
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(saved.iv) }, key, unb64u(saved.cipher));
    const privateJwk = JSON.parse(new TextDecoder().decode(raw));
    const privateKey = await crypto.subtle.importKey('jwk', privateJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
    unlockedTeacherKeys.set(ex.teacherKeyId, privateKey);
    return privateKey;
  } catch { throw new Error(t('aula.x.keyWrong')); }
}
async function encryptSubmission(ex, payload) {
  if (!ex.teacherPublicKey || !ex.teacherKeyId) throw new Error(t('aula.x.keyNoPublic'));
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, bytes);
  const rawAes = await crypto.subtle.exportKey('raw', aes);
  const pub = await crypto.subtle.importKey('jwk', ex.teacherPublicKey, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, rawAes);
  return { mp: 'aula-encrypted', v: 1, alg: 'RSA-OAEP-256+A256GCM', keyId: ex.teacherKeyId, iv: b64u(iv), wrappedKey: b64u(new Uint8Array(wrapped)), ciphertext: b64u(new Uint8Array(cipher)) };
}
async function decryptSubmission(envelope) {
  const keyId = envelope.keyId;
  if (!keyId) throw new Error(t('aula.x.keyNoId'));
  const keyEx = { teacherKeyId: keyId };
  const privateKey = await getTeacherPrivateKey(keyEx);
  const rawAes = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, unb64u(envelope.wrappedKey));
  const aes = await crypto.subtle.importKey('raw', rawAes, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(envelope.iv) }, aes, unb64u(envelope.ciphertext));
  return JSON.parse(new TextDecoder().decode(plain));
}

/* ---------------- formato del ejercicio ---------------- */

// Revisa y limpia un ejercicio que llega de un enlace o archivo (puede venir de cualquiera).
function validate(raw) {
  if (!raw || raw.mp !== 'aula' || typeof raw.title !== 'string') throw new Error('format');
  const str = (v, max) => String(v ?? '').slice(0, max);
  const files = (Array.isArray(raw.files) ? raw.files : []).slice(0, LIMITS.files)
    .map((f) => ({ name: cleanName(f?.name), content: normText(str(f?.content, LIMITS.fileSize)) }))
    .filter((f) => f.name);
  const tests = (Array.isArray(raw.tests) ? raw.tests : []).slice(0, LIMITS.tests)
    .filter((x) => x && TEST_TYPES.includes(x.type))
    .map((x) => {
      const test = { type: x.type };
      for (const k of FIELDS[x.type]) test[k] = str(x[k], LIMITS.field);
      if (x.label) test.label = str(x.label, 300);
      return test;
    });
  // Imágenes, audio y video. En el archivo .mpaula vienen en base64 (data); dentro de Multipad, como blob.
  const media = [];
  let mediaBytes = 0;
  for (const m of (Array.isArray(raw.media) ? raw.media : []).slice(0, LIMITS.media)) {
    const name = cleanName(m?.name);
    if (!name || !MEDIA_RE.test(name)) continue;
    const type = api.mediaType(name);
    const blob = m.blob instanceof Blob ? m.blob : typeof m.data === 'string' ? new Blob([base64ToBytes(m.data)], { type }) : null;
    if (!blob) continue;
    mediaBytes += blob.size;
    if (mediaBytes > LIMITS.mediaTotal) throw new Error('media');
    media.push({ name, type, blob });
  }
  // Cortarlas a la mitad rompería una imagen y todo lo que venga después.
  if (String(raw.instructions || '').length > LIMITS.instructions) throw new Error('instructions');
  return {
    mp: 'aula',
    v: 1,
    media,
    id: str(raw.id, 40) || uid(),
    title: str(raw.title, LIMITS.title).trim() || 'Ejercicio',
    instructions: String(raw.instructions || ''),
    instrHtml: raw.instrHtml === true,
    files,
    tests,
    exam: true,
    // Ejercicios de la versión 1.5 no traen esta opción: ahí solo el examen bloqueaba el pegado.
    blockPaste: true,
    showResults: false,
    salt: str(raw.salt, 40),
    teacherKeyId: str(raw.teacherKeyId, 80),
    teacherPublicKey: raw.teacherPublicKey && typeof raw.teacherPublicKey === 'object' ? raw.teacherPublicKey : null,
  };
}

const publicExercise = (ex) => validate({ ...ex, mp: 'aula' });

async function exerciseFile(ex) {
  const out = publicExercise(ex);
  const media = [];
  for (const m of out.media) media.push({ name: m.name, type: m.type, data: await blobToBase64(m.blob) });
  return new Blob([JSON.stringify({ ...out, media })], { type: 'application/json' });
}

export async function exerciseToLink(ex) {
  const data = b64u(await deflate(JSON.stringify(publicExercise(ex))));
  return `${location.origin}${location.pathname}#${HASH_KEY}${data}`;
}

async function exerciseFromHash(hash) {
  const i = hash.indexOf(HASH_KEY);
  if (i < 0) return null;
  return validate(JSON.parse(await inflate(unb64u(hash.slice(i + HASH_KEY.length)))));
}

export function describeTest(x) {
  if (x.label) return x.label;
  return t('aula.desc.' + x.type, { selector: x.selector, n: x.n || 1, value: x.value, prop: x.prop, attr: x.attr, target: x.target, code: x.code })
    + (x.type === 'attr' && x.value ? ` = "${x.value}"` : '');
}

/* ---------------- pruebas ---------------- */

// src: el código tal como lo escribió el alumno, para las pruebas de tipo "source".
function harness(tests, key, src = '') {
  const T = JSON.stringify(tests).replace(/</g, '\\u003c');
  const S = JSON.stringify(src).replace(/</g, '\\u003c');
  return `<script>(function(){var T=${T};var K=${JSON.stringify(key)};var S=${S};var logs=[],errs=[];
['log','info','warn','error','debug'].forEach(function(l){var o=console[l]||console.log;console[l]=function(){try{logs.push(Array.prototype.map.call(arguments,function(a){if(typeof a==='string')return a;try{return JSON.stringify(a)}catch(e){return String(a)}}).join(' '))}catch(e){}return o.apply(console,arguments)}});
addEventListener('error',function(e){errs.push(e.message||'Error')});
addEventListener('unhandledrejection',function(e){var r=e.reason;errs.push('Promise: '+(r&&r.message||r))});
var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim()};
var low=function(s){return clean(s).toLowerCase()};
var short=function(s){s=clean(s);return s.length>80?s.slice(0,77)+'...':s};
var all=function(sel){try{return Array.prototype.slice.call(document.querySelectorAll(sel))}catch(e){throw new Error('selector: '+sel)}};
var norm=function(prop,val){var d=document.createElement('div');d.style.setProperty(prop,val);if(!d.style.getPropertyValue(prop))return low(val);d.style.position='absolute';d.style.visibility='hidden';document.body.appendChild(d);var c=getComputedStyle(d).getPropertyValue(prop);d.remove();return low(c)};
var has=function(a,b){return low(a).indexOf(low(b))>=0};
var wait=function(ms){return new Promise(function(r){setTimeout(r,ms)})};
function one(t){var els,i,got;
switch(t.type){
case 'exists':els=all(t.selector);return {ok:els.length>0,got:els.length?'':'0'};
case 'count':els=all(t.selector);return {ok:els.length>=(+t.n||1),got:String(els.length)};
case 'text':els=all(t.selector);if(!els.length)return {ok:false,got:'-'};for(i=0;i<els.length;i++)if(has(els[i].textContent,t.value))return {ok:true};return {ok:false,got:short(els[0].textContent)};
case 'style':els=all(t.selector);if(!els.length)return {ok:false,got:'-'};var want=norm(t.prop,t.value);for(i=0;i<els.length;i++){got=low(getComputedStyle(els[i]).getPropertyValue(t.prop));if(got===want||(t.prop==='font-family'&&has(got,String(t.value).replace(/["']/g,''))))return {ok:true}}return {ok:false,got:low(getComputedStyle(els[0]).getPropertyValue(t.prop))};
case 'attr':els=all(t.selector);if(!els.length)return {ok:false,got:'-'};for(i=0;i<els.length;i++){var v=els[i].getAttribute(t.attr);if(v!=null&&(!t.value||has(v,t.value)))return {ok:true}}got=els[0].getAttribute(t.attr);return {ok:false,got:got==null?'-':short(got)};
case 'console':return {ok:has(logs.join('\\n'),t.value),got:short(logs[logs.length-1]||'-')};
case 'noerror':return {ok:errs.length===0,got:short(errs[0]||'')};
case 'click':var b=all(t.selector)[0];if(!b)return {ok:false,got:'-'};b.click();return wait(300).then(function(){var tg=all(t.target);if(!tg.length)return {ok:false,got:'-'};for(var j=0;j<tg.length;j++)if(has(tg[j].textContent,t.value)||has(tg[j].value,t.value))return {ok:true};return {ok:false,got:short(tg[0].textContent||tg[0].value)}});
case 'source':var c=0,p=S.indexOf(t.value);while(p>=0&&t.value){c++;p=S.indexOf(t.value,p+t.value.length)}var need=+t.n||1;return {ok:c>=need,got:String(c)};
case 'js':return Promise.resolve((new Function('return ('+t.code+'\\n)'))()).then(function(r){return {ok:!!r,got:short(String(r))}});
}return {ok:false,got:'?'}}
addEventListener('load',function(){
// Multipad mete los .js y .css del ejercicio dentro de la página; se devuelven src y href para que script[src] y link[href] funcionen.
try{Array.prototype.forEach.call(document.querySelectorAll('script[data-src]'),function(x){if(!x.hasAttribute('src'))x.setAttribute('src',x.getAttribute('data-src'))});
Array.prototype.forEach.call(document.querySelectorAll('style[data-href]'),function(x){var l=document.createElement('link');l.rel='stylesheet';l.disabled=true;l.media='not all';l.setAttribute('href',x.getAttribute('data-href'));l.setAttribute('data-mp-ghost','');x.parentNode.insertBefore(l,x)})}catch(e){}
setTimeout(function(){var out=[],i=0;(function next(){if(i>=T.length){parent.postMessage({__aula:K,results:out},'*');return}
var r;try{r=one(T[i++])}catch(e){r={ok:false,got:short(e&&e.message||e)}}
Promise.resolve(r).then(function(x){out.push(x);next()},function(e){out.push({ok:false,got:short(e&&e.message||e)});next()})})()},300)});
})();<\/script>`;
}

// Corre las pruebas sobre una página armada con estos archivos: [{name, text, id?}].
// La página corre en un iframe aislado (sin acceso a los datos de Multipad).
export async function runTests(files, tests) {
  if (!tests.length) return [];
  const host = files.find((f) => /\.html?$/i.test(f.name));
  if (!host) return tests.map(() => ({ ok: false, got: t('aula.noHtml') }));
  const { html } = await api.buildPage(host, files);
  const key = uid() + uid();
  const doctype = html.match(/^\s*<!doctype[^>]*>/i);
  const src = files.map((f) => f.text || '').join('\n');
  const page = doctype ? doctype[0] + harness(tests, key, src) + html.slice(doctype[0].length) : harness(tests, key, src) + html;
  return new Promise((resolve) => {
    const frame = el('iframe', { class: 'aula-test-frame', sandbox: 'allow-scripts', tabindex: '-1', 'aria-hidden': 'true' });
    let done = false;
    const finish = (results) => {
      if (done) return;
      done = true;
      window.removeEventListener('message', onMsg);
      frame.remove();
      resolve(tests.map((_, i) => ({ ok: !!results[i]?.ok, got: String(results[i]?.got ?? '').slice(0, 200) })));
    };
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow || !e.data || e.data.__aula !== key) return;
      finish(Array.isArray(e.data.results) ? e.data.results : []);
    };
    window.addEventListener('message', onMsg);
    setTimeout(() => finish(tests.map(() => ({ ok: false, got: t('aula.timeout') }))), 12000);
    document.body.append(frame);
    frame.srcdoc = page;
  });
}

function resultsList(tests, results) {
  const list = el('ol', { class: 'aula-results' });
  tests.forEach((x, i) => {
    const r = results[i] || {};
    const li = el('li', { class: r.ok ? 'ok' : 'fail' },
      el('span', { class: 'mark', 'aria-label': r.ok ? t('aula.passed') : t('aula.failed'), text: r.ok ? '✓' : '✗' }),
      el('span', { class: 'what', text: describeTest(x) }));
    if (!r.ok && r.got) li.append(el('span', { class: 'got', text: t('aula.got', { got: r.got }) }));
    list.append(li);
  });
  return list;
}

const score = (results) => results.filter((r) => r.ok).length;

/* ---------------- alumno: abrir un ejercicio ---------------- */

async function saveActive() {
  if (active) sessionStorage.setItem(OPEN_KEY, active.ex.id); else sessionStorage.removeItem(OPEN_KEY);
  clearTimeout(saveSoon);
  saveSoon = null;
  await db.set(ACTIVE_KEY, active ? storedActive() : null);
}
const storedActive = () => ({ ...active, ex: { ...active.ex, instructions: '' } });
const saveActiveSoon = () => { if (!saveSoon) saveSoon = setTimeout(saveActive, 4000); };

async function askStudentIdentity(force = false) {
  let code = (await db.get(CODE_KEY)) || '';
  let name = (await db.get(NAME_KEY)) || '';
  if (!force && active?.studentCode && active?.name) return { code: active.studentCode, name: active.name };
  code = await promptModal({ title: t('aula.x.reg1Title'), text: t('aula.x.reg1Text'), value: code, placeholder: t('aula.x.reg1Ph') });
  if (!code) return null;
  name = await promptModal({ title: t('aula.x.reg2Title'), text: t('aula.x.reg2Text'), value: name, placeholder: t('aula.x.reg2Ph') });
  if (!name) return null;
  code = code.trim().slice(0, 80); name = name.trim().slice(0, 80);
  await db.set(CODE_KEY, code); await db.set(NAME_KEY, name);
  return { code, name };
}

async function startExercise(ex) {
  if (active && active.ex.id !== ex.id) {
    const ok = await confirmModal({ title: t('aula.switchTitle'), text: t('aula.switchText', { old: active.ex.title, title: ex.title }), buttons: [t('ui.cancel'), t('aula.switchOk')] });
    if (!ok) return;
  }
  if (!active || active.ex.id !== ex.id) {
    const ok = await confirmModal({
      title: t('aula.openTitle', { title: ex.title }),
      text: t('aula.openText', { n: ex.files.length + ex.media.length }) + (ex.blockPaste ? ' ' + t('aula.openBlock') : '') + (ex.exam ? ' ' + t('aula.openExam') : ''),
      buttons: [t('ui.cancel'), t('aula.openOk')],
    });
    if (!ok) return;
  }
  const prev = (await db.get(ACTIVE_KEY));
  const same = prev && prev.ex?.id === ex.id ? prev : null;
  const identity = same?.studentCode && same?.name ? { code: same.studentCode, name: same.name } : await askStudentIdentity();
  if (!identity) { toast(t('aula.x.regRequired')); return; }
  active = same || {
    ex,
    folder: cleanFolder(t('menu.aula')) + '/' + cleanFolder(ex.title),
    docIds: {},
    name: identity.name,
    studentCode: identity.code,
    startedAt: Date.now(),
    activeMs: 0,
    events: [],
    lastResults: null,
    submittedAt: null,
    history: { events: [], truncated: false },
  };
  active.ex = ex;
  active.name = identity.name; active.studentCode = identity.code;
  // Crea los archivos iniciales que falten (si ya los tenía, se conserva su trabajo).
  // Si ya hay archivos de este ejercicio en su carpeta (por ejemplo, salió y volvió a entrar), se reutilizan.
  if (!same) api.resetRunPanel?.();
  const inFolder = (await api.allDocs()).filter((d) => (d.folder || '') === active.folder);
  for (const f of ex.files) {
    const id = active.docIds[f.name];
    if (id && await api.docText(id)) continue;
    const prevDoc = inFolder.find((d) => d.name === f.name);
    if (prevDoc) { active.docIds[f.name] = prevDoc.id; continue; }
    const rec = await api.createDoc({ name: f.name, content: f.content, savedContent: '', folder: active.folder });
    active.docIds[f.name] = rec.id;
  }
  // Las imágenes, el audio y el video van a la sección Imágenes. Después no hace falta cargarlos en la sesión.
  const have = new Set((await sessionMedia()).map((a) => a.name));
  for (const m of ex.media) {
    if (!have.has(m.name)) await api.addMedia(new File([m.blob], m.name, { type: m.type }), { folder: active.folder, given: true });
  }
  active.ex = { ...ex, media: [] };
  await db.set(INSTR_KEY, ex.instructions);
  await saveActive();
  api.showSidebar();
  api.refreshDocList();
  api.refreshImages();
  // En examen se cierran las pestañas de otros documentos.
  if (ex.exam) api.closeTabsExcept(Object.values(active.docIds));
  // Abre todos los archivos del ejercicio en pestañas y deja activo el HTML.
  for (const f of ex.files) await api.showDoc(active.docIds[f.name]);
  const first = ex.files.find((f) => /^index\.html?$/i.test(f.name)) || ex.files.find((f) => /\.html?$/i.test(f.name)) || ex.files[0];
  if (first) await api.showDoc(active.docIds[first.name]);
  renderBar();
  openDrawer('instructions');
}

async function openFromHash() {
  if (!api) return false;
  if (!location.hash.includes(HASH_KEY)) return false;
  let ex;
  try {
    ex = await exerciseFromHash(location.hash);
  } catch {
    toast(t('aula.badLink'), { timeout: 10000 });
  }
  history.replaceState(null, '', location.pathname + location.search);
  if (ex) await startExercise(ex);
  return true;
}

export async function openExerciseFile(file) {
  try {
    const ex = validate(JSON.parse(await file.text()));
    await startExercise(ex);
  } catch {
    toast(t('aula.badFile', { name: file.name }), { timeout: 8000 });
  }
}

function pickFiles(accept, multiple, onFiles) {
  const input = el('input', { type: 'file', accept, hidden: true });
  input.multiple = multiple;
  input.addEventListener('change', () => { const files = [...input.files]; input.remove(); if (files.length) onFiles(files); });
  document.body.append(input);
  input.click();
}

/* ---------------- alumno: barra, instrucciones, comprobar, entregar ---------------- */

async function studentFiles() {
  const out = [];
  // También cuenta un archivo del ejercicio que el alumno haya movido a otra carpeta.
  const ids = new Set(Object.values(active.docIds));
  const docs = (await api.allDocs()).filter((d) => (d.folder || '') === active.folder || ids.has(d.id));
  for (const d of docs) {
    const current = await api.docText(d.id);
    out.push({ name: cleanName(d.name), text: current ? current.text : '', id: d.id });
  }
  return out;
}

const sessionMedia = async () => (await api.allAssets()).filter((a) => (a.folder || '') === active.folder);

// Dónde va cada imagen dentro del ZIP: en la ruta con la que la llama el HTML (images/foto.png), para que
// la página descomprimida también funcione. Si el código no la nombra, en la raíz.
function mediaPath(name, files) {
  const re = new RegExp(`["'(=]\\s*((?:[\\w. %-]+/)*)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '(?: |%20)')}`, 'gi');
  for (const f of files) {
    const dir = /\.html?$/i.test(f.name) && [...f.text.matchAll(re)].map((m) => m[1]).find((d) => d.replace(/^(\.?\/)+/, ''));
    if (dir && !dir.includes('..')) return decodeURI(dir).replace(/^(\.?\/)+/, '') + name;
  }
  return name;
}

function renderBar() {
  const bar = $('#aulaBar');
  bar.hidden = !active;
  api.syncMenu();
  document.body.classList.toggle('aula-exam', !!active?.ex.exam);
  if (!active) { closeDrawer(); api.onLayout(); return; }
  $('#aulaTitle').textContent = active.ex.title;
  $('#aulaExamBadge').hidden = !active.ex.exam;
  $('#aulaStudent').textContent = active.name;
  $('#aulaTime').textContent = t('aula.minutes', { n: fmtMin(active.activeMs) });
  const r = active.lastResults;
  const s = $('#aulaScore');
  s.hidden = !r || !active.ex.showResults || !active.ex.tests.length;
  if (r) s.textContent = t('aula.score', { ok: score(r), total: active.ex.tests.length });
  s.classList.toggle('all', !!r && score(r) === active.ex.tests.length);
  $('#aulaSubmitted').hidden = !active.submittedAt;
  if (active.submittedAt) $('#aulaSubmitted').textContent = t('aula.submittedAt', { time: fmtTime(active.submittedAt) });
  api.onLayout();
}

let drawerTab = 'instructions';
// Las instrucciones son Markdown; también aceptan <mark> y <span style="color:…"> (la barra de formato los inserta).
// renderMarkdown las limpia con DOMPurify y el iframe no ejecuta scripts.
export const TEXT_COLORS = ['#e5484d', '#3b82f6', '#22a55a', '#f08c00', '#9b5de5'];
// Las instrucciones nuevas son HTML; las de ejercicios antiguos, Markdown.
// El HTML se pasa en una sola línea: si no, los saltos y las sangrías de una tabla pegada se leerían como código.
async function cleanInstructions(src, isHtml) {
  const { renderMarkdown } = await import('../vendor/markdown.js'); // también limpia con DOMPurify
  if (!isHtml && !/^\s*<(div|p|h\d|table|ul|ol|img|span|b|pre|font)\b/i.test(src)) return renderMarkdown(src);
  const box = document.implementation.createHTMLDocument('').createElement('div');
  box.innerHTML = src;
  const html = box.innerHTML.replace(/(<pre\b[\s\S]*?<\/pre>)|\n/gi, (all, pre) => (pre ? pre.replace(/\n/g, '&#10;') : ' '));
  return renderMarkdown(`<div>${html}</div>`).trim().replace(/^<div>|<\/div>$/g, '');
}

/* ---------------- pegar imágenes y tablas en las instrucciones ---------------- */

// Imagen lista para guardar dentro del ejercicio. Las grandes se reducen a 1600 px de ancho.
async function imageData(file) {
  const asUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  if (file.size < 300 * 1024 || /gif|svg/.test(file.type)) return asUrl(file);
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bmp.width);
  const canvas = el('canvas', { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const small = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.88));
  return asUrl(small && small.size < file.size ? small : file);
}

// Limpia lo que llega de Word, Excel, Google Docs o una página: conserva la estructura y quita estilos
// que en el panel del alumno (claro u oscuro) dejarían texto ilegible. Devuelve también cuántas imágenes no se pudieron leer.
async function cleanPaste(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('style, script, meta, link, title').forEach((x) => x.remove());
  let lost = 0;
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (/^data:image\//i.test(src)) continue;
    let data = null;
    if (/^(https?|blob):/i.test(src)) {
      try { const r = await fetch(src); const b = await r.blob(); if (r.ok && /^image\//.test(b.type)) data = await imageData(b); } catch { /* el sitio no permite copiarla */ }
    }
    if (data) img.setAttribute('src', data);
    else if (!/^https:/i.test(src)) { img.remove(); lost++; } // una ruta del equipo del docente no existe en el del alumno
  }
  for (const x of doc.body.querySelectorAll('*')) {
    const cell = /^(TD|TH|TR)$/.test(x.tagName);
    const keep = [];
    for (const prop of ['text-align', 'font-weight', 'font-style', 'text-decoration-line']) { const v = x.style.getPropertyValue(prop); if (v) keep.push(`${prop}:${v}`); }
    const bg = cell && (x.style.backgroundColor || x.getAttribute('bgcolor'));
    if (bg && !/^(transparent|initial|inherit|white|#fff(fff)?|rgb\(255, 255, 255\))$/i.test(bg)) keep.push(`background-color:${bg}`, `color:${x.style.color || '#111'}`);
    for (const a of [...x.attributes]) if (!/^(href|src|alt|colspan|rowspan)$/i.test(a.name)) x.removeAttribute(a.name);
    if (keep.length) x.setAttribute('style', keep.join(';'));
  }
  const inner = (doc.body.innerHTML.match(/<!--StartFragment-->([\s\S]*)<!--EndFragment-->/i)?.[1] || doc.body.innerHTML).replace(/<!--[\s\S]*?-->/g, '');
  return { html: await cleanInstructions(inner, true), lost };
}

function enablePaste(area, onChange) {
  const insert = (html) => {
    if (area.innerHTML.length + html.length > LIMITS.instructions) { toast(t('aula.ed.instrBig'), { timeout: 10000 }); return; }
    area.focus();
    document.execCommand('insertHTML', false, html);
    onChange();
  };
  const insertImages = async (files) => {
    for (const f of files) {
      try { insert(`<img src="${await imageData(f)}" alt=""><br>`); }
      catch { toast(t('aula.ed.badType', { name: f.name || 'image' }), { timeout: 8000 }); }
    }
  };
  const images = (dt) => [...dt.files].filter((f) => /^image\//.test(f.type));
  area.addEventListener('paste', async (e) => {
    const files = images(e.clipboardData);
    const html = e.clipboardData.getData('text/html');
    if (!html && !files.length) return; // texto sencillo: lo pega el navegador
    e.preventDefault();
    // Al copiar una imagen suelta el portapapeles trae el archivo y un <img>: se usa el archivo.
    // Excel trae la tabla y además una foto de la tabla: se usa la tabla.
    const probe = html ? new DOMParser().parseFromString(html, 'text/html').body : null;
    probe?.querySelectorAll('style, script').forEach((x) => x.remove());
    if (files.length && (!probe || (!probe.textContent.trim() && !probe.querySelector('table')))) { await insertImages(files); return; }
    const { html: clean, lost } = await cleanPaste(html);
    insert(/<\/table>\s*(<\/div>\s*)*$/i.test(clean) ? clean + '<p><br></p>' : clean); // para poder seguir escribiendo fuera de la tabla
    if (lost) toast(t('aula.ed.imgLost', { n: lost }), { timeout: 12000 });
  });
  area.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  area.addEventListener('drop', (e) => {
    const files = images(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    insertImages(files);
  });
}

async function instructionsPage(src, isHtml) {
  const dark = document.documentElement.dataset.theme !== 'light';
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
body{margin:0;padding:14px 16px;font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:${dark ? '#dbe3f4' : '#172036'};background:${dark ? '#0f1529' : '#f6f8fc'}}
h1,h2,h3{line-height:1.25;margin:1em 0 .4em}h1{font-size:20px}h2{font-size:17px}h3{font-size:15px}
code,pre{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;background:${dark ? '#18213b' : '#e1e7f3'};border-radius:5px}
code{padding:1px 4px}pre{padding:10px;overflow:auto}pre code{padding:0;background:none}
mark{background:#ffe066;color:#1a1a1a;padding:0 3px;border-radius:3px}
a{color:${dark ? '#6ea2ff' : '#1f63e6'}}img{max-width:100%;height:auto}li{margin:.2em 0}
table{border-collapse:collapse;max-width:100%;margin:.6em 0}td,th{border:1px solid ${dark ? '#3a4668' : '#b9c2d8'};padding:5px 9px;text-align:left;vertical-align:top}td p,th p{margin:0}
</style></head><body>${await cleanInstructions(src, isHtml)}</body></html>`;
}

// Barra de formato para el cuadro de instrucciones: envuelve la selección con Markdown o con <mark>/<span>.
function formatBar(area, onChange) {
  const run = (command, value = null) => {
    area.focus();
    try {
      if (command === 'fontSize' || command === 'foreColor' || command === 'hiliteColor') document.execCommand('styleWithCSS', false, true);
      document.execCommand(command, false, value);
    } catch {}
    onChange();
  };
  const btn = (key, label, title, command, value = null) => {
    const b = el('button', { type: 'button', class: 'aula-fmt-btn fmt-' + key, title, 'aria-label': title }, label);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => run(command, value));
    return b;
  };
  const bar = el('div', { class: 'aula-fmt', role: 'toolbar', 'aria-label': t('aula.fmt.bar') },
    btn('bold', el('b', { text: 'B' }), t('aula.fmt.bold'), 'bold'),
    btn('italic', el('i', { text: 'I' }), t('aula.fmt.italic'), 'italic'),
    btn('underline', el('u', { text: 'U' }), t('aula.fmt.underline'), 'underline'),
    btn('heading', 'H2', t('aula.fmt.heading'), 'formatBlock', 'h2'),
    btn('bullets', '•', t('aula.fmt.bullets'), 'insertUnorderedList'),
    btn('numbers', '1.', t('aula.fmt.numbers'), 'insertOrderedList'),
    btn('link', t('aula.fmt.linkShort'), t('aula.fmt.link'), 'createLink', 'https://'),
    btn('code', '</>', t('aula.fmt.code'), 'formatBlock', 'pre'),
    btn('mark', el('mark', { text: 'ab' }), t('aula.fmt.mark'), 'hiliteColor', '#ffe066'));
  const size = el('select', { class: 'aula-fmt-size', 'aria-label': t('aula.fmt.size') },
    ...[['2', t('aula.x.sizeS')], ['3', t('aula.x.sizeM')], ['4', t('aula.x.sizeL')], ['5', t('aula.x.sizeXL')]].map(([v, label]) => el('option', { value: v, text: label })));
  size.value = '3';
  size.addEventListener('change', () => run('fontSize', size.value));
  bar.append(size, el('span', { class: 'sep' }));
  TEXT_COLORS.forEach((c, i) => {
    const name = t('aula.fmt.c' + i);
    const b = el('button', { type: 'button', class: 'aula-fmt-btn swatch', title: t('aula.fmt.color', { color: name }), 'aria-label': t('aula.fmt.color', { color: name }) },
      el('span', { style: `background:${c}` }));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => run('foreColor', c));
    bar.append(b);
  });
  area.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const cmd = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
    if (cmd) { e.preventDefault(); run(cmd); }
  });
  return bar;
}
async function openDrawer(tab = drawerTab) {
  if (!active) return;
  drawerTab = tab;
  const drawer = $('#aulaDrawer');
  const body = $('#aulaDrawerBody');
  body.textContent = '';
  drawer.hidden = false;
  $('#aulaBtnInstr').classList.toggle('on', tab === 'instructions');
  $('#aulaBtnCheck').classList.toggle('on', tab === 'results');
  if (tab === 'instructions') {
    $('#aulaDrawerTitle').textContent = t('aula.instructions');
    const frame = el('iframe', { class: 'aula-instr', sandbox: 'allow-popups allow-popups-to-escape-sandbox', title: t('aula.instructions') });
    frame.srcdoc = await instructionsPage(active.ex.instructions || t('aula.noInstructions'), active.ex.instrHtml);
    body.append(frame);
    if (active.ex.tests.length) {
      body.append(el('p', { class: 'aula-hint', text: active.ex.showResults ? t('aula.hintCheck', { n: active.ex.tests.length }) : t('aula.hintHidden') }));
    }
    if (active.ex.blockPaste) body.append(el('p', { class: 'aula-hint', text: t('aula.hintBlock') }));
    body.append(el('p', { class: 'aula-hint', text: t('aula.hintResume') }));
  } else {
    $('#aulaDrawerTitle').textContent = t('aula.results');
    if (!active.ex.tests.length) body.append(el('p', { class: 'aula-hint', text: t('aula.noTests') }));
    else if (!active.ex.showResults) body.append(el('p', { class: 'aula-hint', text: t('aula.hintHidden') }));
    else if (!active.lastResults) body.append(el('p', { class: 'aula-hint', text: t('aula.checking') }));
    else {
      const ok = score(active.lastResults);
      const total = active.ex.tests.length;
      body.append(el('p', { class: 'aula-summary' + (ok === total ? ' all' : ''), text: ok === total ? t('aula.allPassed') : t('aula.score', { ok, total }) }));
      body.append(resultsList(active.ex.tests, active.lastResults));
    }
  }
  api.onLayout();
}
function closeDrawer() {
  $('#aulaDrawer').hidden = true;
  $('#aulaBtnInstr')?.classList.remove('on');
  $('#aulaBtnCheck')?.classList.remove('on');
  api?.onLayout();
}
// El panel de instrucciones se abre encima de la vista previa: al ejecutar se quita para poder usar la página.
export function uncoverPreview() {
  if (!$('#aulaDrawer').hidden) closeDrawer();
}
function toggleDrawer(tab) {
  if (!$('#aulaDrawer').hidden && drawerTab === tab) closeDrawer(); else openDrawer(tab);
}

async function check({ quiet = false } = {}) {
  if (!active) return null;
  if (!active.ex.tests.length) { if (!quiet) toast(t('aula.noTests')); return []; }
  if (!quiet) { active.lastResults = null; openDrawer('results'); }
  const results = await runTests(await studentFiles(), active.ex.tests);
  active.lastResults = results;
  await saveActive();
  renderBar();
  if (!quiet) openDrawer('results');
  return results;
}

// Documentos e imágenes que no son del ejercicio. Al entregar también se borran, así que antes se ofrece bajarlos.
// Sin ejercicio activo, es todo lo que hay en el editor (lo usa Archivo → Cerrar todo).
// everything = true también cuenta lo del ejercicio (al salir sin entregar).
export async function otherWork(everything = false) {
  const own = everything ? null : active;
  const ids = new Set(Object.values(own?.docIds || {}));
  const docs = (await api.allDocs()).filter((d) => (!own || (d.folder || '') !== own.folder) && !ids.has(d.id)
    && d.text.trim() && !(d.name === t('welcome.name') && d.text === t('welcome.doc')));
  const media = (await api.allAssets()).filter((a) => !own || (a.folder || '') !== own.folder);
  return { docs, media, n: docs.length + media.length };
}

export async function downloadOtherWork({ docs, media }) {
  const used = new Set();
  const free = (folder, name) => {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let path;
    for (let i = 1; !path || used.has(path.toLowerCase()); i++) path = (folder ? folder + '/' : '') + stem + (i > 1 ? ` (${i})` : '') + ext;
    used.add(path.toLowerCase());
    return path;
  };
  const entries = docs.map((d) => ({ path: free(d.folder, d.name), text: d.text }));
  for (const a of media) entries.push({ path: free(a.folder || 'images', a.name), bytes: new Uint8Array(await a.blob.arrayBuffer()) });
  api.downloadBlob(makeZip(entries), 'multipad-backup.zip');
}

async function submit() {
  if (!active || submitting) return;
  submitting = true;
  try { await submitNow(); } finally { submitting = false; }
}

async function submitNow() {
  const name = active.name;
  if (!name || !active.studentCode) { toast(t('aula.needIdentity')); return; }
  const files = await studentFiles();
  const media = await sessionMedia();
  if (!files.length) { toast(t('aula.noStudentFiles')); return; }

  // El servidor acepta ZIP de hasta 15 MB. Lo del alumno va siempre; lo que incluyó el docente, mientras quepa.
  const enc = new TextEncoder();
  let total = files.reduce((n, f) => n + enc.encode(f.text).length + 300, 1000);
  const chosen = media.filter((a) => !a.given);
  total += chosen.reduce((n, a) => n + a.size + 300, 0);
  if (total > LIMITS.zipTotal) {
    const big = [...chosen].sort((a, b) => b.size - a.size).slice(0, 3).map((a) => `${a.name} (${(a.size / 1048576).toFixed(1)} MB)`).join(', ');
    toast(t('aula.tooBig', { mb: (total / 1048576).toFixed(1), big }), { timeout: 14000 });
    return;
  }
  const skipped = [];
  for (const a of media.filter((x) => x.given).sort((x, y) => x.size - y.size)) {
    if (total + a.size + 300 > LIMITS.zipTotal) { skipped.push(a.name); continue; }
    total += a.size + 300;
    chosen.push(a);
  }

  const zipName = `${slug(active.ex.title)}-${slug(name)}.zip`;
  for (;;) {
    const others = await otherWork();
    const choice = await confirmModal({
      title: t('aula.submitTitle'),
      text: t('aula.submitText2', { name, file: zipName, n: files.length + chosen.length }) + (others.n ? ' ' + t('aula.submitOthers', { n: others.n }) : ''),
      buttons: others.n ? [t('ui.cancel'), t('aula.submitBackup'), t('aula.submitOk2')] : [t('ui.cancel'), t('aula.submitOk2')],
    });
    if (!choice) return;
    if (others.n && choice === 1) { await downloadOtherWork(others); continue; }
    break;
  }
  const submittedAt = Date.now();
  const register = [
    `ID: ${active.studentCode}`,
    `${t('aula.x.regName')}: ${name}`,
    `${t('aula.x.regDate')}: ${new Date(submittedAt).toISOString()}`,
    `${t('aula.x.regTitle')}: ${active.ex.title}`,
    ...(skipped.length ? [`${t('aula.x.regSkipped')}: ${skipped.join(', ')}`] : []),
  ].join('\r\n') + '\r\n';
  const zipEntries = files.map((f) => {
    let path = cleanName(f.name);
    if (path.toLowerCase() === 'register.txt') path = 'student_register.txt';
    return { path, text: String(f.text ?? '') };
  });
  for (const a of chosen) zipEntries.push({ path: mediaPath(a.name, files), bytes: new Uint8Array(await a.blob.arrayBuffer()), stamp: `${a.size}:${a.updated}` });
  zipEntries.push({ path: 'register.txt', text: register });
  const zip = makeZip(zipEntries);
  // Copia local para el alumno: se descarga ANTES de enviar, así conserva su ZIP aunque falle la red.
  // En un reintento con el mismo contenido se reutiliza el mismo ID de entrega (evita duplicados)
  // y no se vuelve a descargar.
  const sig = JSON.stringify(zipEntries.filter((e) => e.path !== 'register.txt').map((e) => [e.path, e.stamp || e.text]));
  if (!pendingSubmit || pendingSubmit.sig !== sig || pendingSubmit.folder !== active.folder) {
    pendingSubmit = { id: newSubmissionId(), sig, folder: active.folder, downloadedAt: 0 };
  }
  if (!pendingSubmit.downloadedAt) {
    try { api.downloadBlob(zip, zipName); pendingSubmit.downloadedAt = Date.now(); }
    catch (err) { toast(t('aula.zipFail', { msg: err.message || err }), { timeout: 8000 }); }
  }
  try {
    toast(t('aula.sending'), { timeout: 30000 });
    await cloudRequest('submit', {
      submission_id: pendingSubmit.id,
      assignment_id: String(active.ex.id),
      assignment_title: String(active.ex.title),
      student_id: String(active.studentCode),
      student_name: String(name),
      submitted_at: new Date(submittedAt).toISOString(),
      file_name: zipName,
      zip_base64: await blobToBase64(zip),
    });
  } catch (err) {
    toast(t('aula.sendFail', { msg: err.message }), { timeout: 12000 });
    return;
  }
  // La recarga cancelaría una descarga recién iniciada: se le da tiempo a empezar.
  const wait = 1200 - (Date.now() - pendingSubmit.downloadedAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  // El menú Aula queda oculto hasta que el docente vuelva a activar sus herramientas en Ajustes.
  await api.wipeWorkspace(t('aula.sentClean'), { hideClassroom: true });
}

export const inExercise = () => !!active;

// Olvida la sesión sin guardarla: el editor se está vaciando.
export function dropSession() {
  clearTimeout(saveSoon);
  saveSoon = null;
  active = null;
  pendingSubmit = null;
  sessionStorage.removeItem(OPEN_KEY);
}

// Huella de la entrega: detecta cambios hechos a mano en el .zip. No es una firma: quien conozca
// el formato puede recalcularla.
function fingerprint(meta, files) {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
  const parts = [meta.exercise.salt, meta.exercise.id, meta.student, meta.submittedAt, meta.tests.passed,
    meta.exam ? [meta.exam.leaves, meta.exam.pastesBlocked] : null, sorted.map((f) => [f.name, normText(f.text)])];
  // Desde la versión 1.6 la huella cubre también el historial de escritura.
  if (meta.writing) parts.push(meta.writing, meta.history?.events || []);
  return sha256(JSON.stringify(parts));
}

// Salir limpia el editor igual que entregar. Aquí el trabajo no llegó al docente, así que antes se ofrece una copia.
async function leaveExercise() {
  if (!active || submitting) return;
  for (;;) {
    const work = await otherWork(true);
    const choice = await confirmModal({
      title: t('aula.leaveTitle'),
      text: t('aula.leaveText', { title: active.ex.title, n: work.n }),
      buttons: work.n ? [t('ui.cancel'), t('closeAll.backup'), t('aula.leaveOk')] : [t('ui.cancel'), t('aula.leaveOk')],
    });
    if (!choice) return;
    if (!work.n || choice === 2) break;
    await downloadOtherWork(work);
  }
  await api.wipeWorkspace(t('aula.left'), { hideClassroom: true });
}

/* ---------------- bloqueo de pegado e historial de escritura ---------------- */

const exerciseDocIds = () => (active ? Object.values(active.docIds) : []);
export function registerExerciseDoc(id, name) { if (active && id && name) { active.docIds[name] = id; saveActiveSoon(); } }
// Actualiza el índice de archivos de la sesión cuando el alumno renombra uno propio.
export function renameExerciseDoc(id, oldName, newName) {
  if (!active || !id) return false;
  const entries = Object.entries(active.docIds);
  const index = entries.findIndex(([, docId]) => docId === id);
  // Los archivos que dio el docente se siguen buscando por su nombre original.
  if (index < 0 || active.ex.files.some((f) => f.name === entries[index][0])) return false;
  // Sustituir la clave en la misma posición conserva los índices usados por el historial de escritura.
  entries[index] = [newName, id];
  active.docIds = Object.fromEntries(entries);
  saveActiveSoon();
  return true;
}
const isExerciseDoc = (docId) => exerciseDocIds().includes(docId);
const blocks = () => !!active && (active.ex.blockPaste || active.ex.exam);
const blocksDoc = (docId) => blocks() && isExerciseDoc(docId);
const BULK = 30; // caracteres que entran de una sola vez sin pegar: un teclado de celular que pega por su cuenta, un programa que escribe solo…

// Durante un ejercicio se pueden crear archivos nuevos (se escriben a mano), pero no abrir otros del equipo:
// por ahí podría entrar código de afuera.
export function filesLocked(action = 'external') {
  if (action === 'create') return false;
  if (!blocks()) return false;
  toast(t('aula.filesLocked'));
  return true;
}

function logEvent(type, extra = {}) {
  if (!active) return;
  active.events.push({ type, at: Date.now(), ...extra });
  if (active.events.length > 500) active.events.splice(0, active.events.length - 500);
  saveActiveSoon();
}

// Lo que se copia en un editor de Multipad. Solo eso se puede volver a pegar en un ejercicio con bloqueo,
// y solo si salió de los archivos del propio ejercicio.
export function onCopy(view, docId) {
  const st = view.state;
  const ranges = st.selection.ranges;
  const text = ranges.every((r) => r.empty)
    ? ranges.map((r) => st.doc.lineAt(r.head).text + '\n').join('')
    : ranges.filter((r) => !r.empty).map((r) => st.sliceDoc(r.from, r.to)).join(st.lineBreak);
  lastCopy = { text, docId };
}

// Devuelve true si el pegado se bloqueó.
export function onPaste(e, docId) {
  allowedExternalPaste = false;
  if (!isExerciseDoc(docId)) return false;
  const text = normText(e.clipboardData?.getData('text/plain') || '').trim();
  if (!text) return false;
  const internal = lastCopy && isExerciseDoc(lastCopy.docId) && normText(lastCopy.text).trim() === text;
  if (internal) return false;
  if (!blocks()) { allowedExternalPaste = true; return false; }
  e.preventDefault();
  logEvent('paste', { chars: text.length });
  toast(t('aula.pasteBlocked'));
  return true;
}
export function onDrop(e, docId) {
  if (!blocksDoc(docId)) return false;
  if (e.dataTransfer?.types?.includes('text/plain') && !e.dataTransfer.types.includes('application/x-multipad-tab')) {
    e.preventDefault();
    logEvent('paste', { drop: true });
    toast(t('aula.pasteBlocked'));
    return true;
  }
  return false;
}

// Filtro de transacciones: un bloque largo que entra "tecleado" de una vez (sin evento de pegar) también se bloquea.
// Devuelve true para descartar la transacción.
export function rejectInsert(docId, tr, userEvent) {
  if (!blocksDoc(docId) || !tr.docChanged || !/^input\.type/.test(userEvent || '')) return false;
  let big = false;
  tr.changes.iterChanges((_fa, _ta, _fb, _tb, ins) => { if (ins.length >= BULK) big = true; });
  if (!big) return false;
  logEvent('paste', { chars: tr.changes.newLength - tr.changes.length, typed: true });
  toast(t('aula.pasteBlocked'));
  return true;
}

// Clase de cambio: t tecleado, c autocompletado, p pegado de dentro del ejercicio, x pegado de fuera,
// b bloque grande sin pegar, d borrado, u deshacer o rehacer, o otro comando (duplicar línea, ordenar…).
function kindOf(userEvent, inserted, deleted) {
  const ue = userEvent || '';
  if (/^(undo|redo)/.test(ue)) return 'u';
  if (/^input\.paste|^input\.drop/.test(ue)) { const k = allowedExternalPaste ? 'x' : 'p'; allowedExternalPaste = false; return k; }
  if (/^input\.complete/.test(ue)) return 'c';
  if (/^input\.type/.test(ue)) return inserted >= BULK ? 'b' : 't';
  if (/^delete/.test(ue) || (!inserted && deleted)) return 'd';
  return 'o';
}

// Cada cambio de un archivo del ejercicio queda en el historial: [ms desde el inicio, archivo, clase, [[desde, hasta, texto]…]].
export function onEdit(docId, tr, userEvent) {
  if (!active || !tr.docChanged) return;
  const fileNames = Object.keys(active.docIds);
  const fileIdx = fileNames.findIndex((name) => active.docIds[name] === docId);
  if (fileIdx < 0) return;
  const h = active.history || (active.history = { events: [], truncated: false });
  if (h.truncated) return;
  const changes = [];
  let inserted = 0, deleted = 0;
  tr.changes.iterChanges((fa, ta, _fb, _tb, ins) => { const text = ins.toString(); changes.push([fa, ta, text]); inserted += text.length; deleted += ta - fa; });
  const kind = kindOf(userEvent, inserted, deleted);
  const now = Date.now() - active.startedAt;
  const last = h.events[h.events.length - 1];
  // Escritura seguida en el mismo lugar: se junta en un solo evento para que el historial no crezca de más.
  if (last && kind === 't' && last[2] === 't' && last[1] === fileIdx && changes.length === 1 && last[3].length === 1
      && changes[0][0] === changes[0][1] && changes[0][0] === last[3][0][0] + last[3][0][2].length && last[3][0][0] === last[3][0][1]
      && last[3][0][2].length < 24 && now - (last[4] ?? last[0]) < 2000) {
    last[3][0][2] += changes[0][2];
    last[4] = now;
  } else {
    h.events.push([now, fileIdx, kind, changes]);
  }
  if (h.events.length > 30000) h.truncated = true;
  saveActiveSoon();
}

function statsFrom(events, pastesBlocked) {
  const st = { typed: 0, moved: 0, external: 0, deleted: 0, bulkEvents: 0, pastesBlocked };
  for (const ev of events || []) {
    const ins = ev[3].reduce((n, c) => n + c[2].length, 0);
    st.deleted += ev[3].reduce((n, c) => n + (c[1] - c[0]), 0);
    if (ev[2] === 't' || ev[2] === 'c') st.typed += ins;
    else if (ev[2] === 'p' || ev[2] === 'o') st.moved += ins;
    else if (ev[2] === 'x' || ev[2] === 'b') { st.external += ins; if (ins >= BULK) st.bulkEvents++; }
  }
  st.handPct = st.typed + st.external ? Math.round((100 * st.typed) / (st.typed + st.external)) : 100;
  return st;
}
function writingStats() {
  return { ...statsFrom(active.history?.events, active.events.filter((e) => e.type === 'paste').length), truncated: !!active.history?.truncated };
}

// En examen, la lista del panel lateral muestra solo los archivos del examen.
// Carpeta destino para los archivos e imágenes que el alumno agrega durante un ejercicio.
export function newDocFolder() {
  return active ? active.folder : '';
}

export const hiddenAsset = (a) => !!active?.ex.exam && (a.folder || '') !== active.folder;

export function hiddenInList(rec) {
  if (!active?.ex.exam) return false;
  return !Object.values(active.docIds).includes(rec.id);
}

let awaySince = 0;
function markAway() {
  if (!active?.ex.exam || awaySince) return;
  awaySince = Date.now();
}
function markBack() {
  if (!awaySince) return;
  const ms = Date.now() - awaySince;
  awaySince = 0;
  if (ms >= 1500) {
    logEvent('leave', { ms });
    toast(t('aula.leftWindow', { s: Math.round(ms / 1000) }));
  }
}

/* ---------------- docente: crear ejercicio ---------------- */

async function loadMine() { return (await db.get(MINE_KEY)) || []; }
async function saveMine(list) { await db.set(MINE_KEY, list); }

function field(label, input, hint) {
  return el('label', { class: 'aula-field' }, el('span', { class: 'lbl', text: label }), input, hint ? el('span', { class: 'hint', text: hint }) : null);
}

async function editor(existing = null) {
  const all = (await api.allDocs()).sort((a, b) => ((a.folder || '') + '/' + a.name).localeCompare((b.folder || '') + '/' + b.name));
  const ex = existing ? structuredClone(existing) : {
    mp: 'aula', v: 1, id: uid() + Date.now().toString(36), title: '', instructions: '', files: [], tests: [],
    media: [], exam: true, blockPaste: true, salt: uid() + uid(), srcIds: {},
  };
  ex.srcIds = ex.srcIds || {};

  const title = el('input', { type: 'text', value: ex.title, placeholder: t('aula.ed.titlePh'), maxlength: String(LIMITS.title) });
  const instr = el('div', { class: 'aula-instr-editor', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('aula.ed.instr'), id: 'aulaInstrInput', spellcheck: 'true' });
  instr.dataset.placeholder = t('aula.ed.instrPh');
  instr.innerHTML = await cleanInstructions(ex.instructions || '', ex.instrHtml);
  const preview = el('iframe', { class: 'aula-instr-preview', sandbox: 'allow-popups allow-popups-to-escape-sandbox', title: t('aula.fmt.preview'), hidden: true });
  let previewSoon = null;
  const refreshPreview = () => {
    if (preview.hidden) return;
    clearTimeout(previewSoon);
    previewSoon = setTimeout(async () => { preview.srcdoc = await instructionsPage(instr.innerHTML || t('aula.noInstructions'), true); }, 250);
  };
  instr.addEventListener('input', refreshPreview);
  enablePaste(instr, refreshPreview);
  const previewBtn = el('button', { type: 'button', class: 'aula-fmt-btn wide', 'aria-pressed': 'false', text: t('aula.fmt.preview') });
  previewBtn.addEventListener('click', () => {
    preview.hidden = !preview.hidden;
    previewBtn.setAttribute('aria-pressed', String(!preview.hidden));
    refreshPreview();
  });
  const fmtBar = formatBar(instr, refreshPreview);
  fmtBar.append(el('span', { class: 'grow' }), previewBtn);

  // Archivos iniciales: se guarda su contenido al marcarlos.
  // Archivos del ejercicio: código en Documentos del espacio; imágenes, audio y video en Imágenes.
  const codeList = el('div', { class: 'aula-files' });
  const mediaList = el('div', { class: 'aula-files' });
  ex.media = ex.media || [];
  let assets = await api.allAssets();
  const urls = [];
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const label = (x) => (x.folder ? x.folder + '/' : '') + x.name;

  const addCode = (d) => {
    const same = ex.files.findIndex((f) => f.name === d.name);
    if (same < 0 && ex.files.length >= LIMITS.files) { toast(t('aula.ed.tooMany', { n: LIMITS.files })); return false; }
    const f = { name: d.name, content: d.text };
    if (same < 0) ex.files.push(f); else ex.files[same] = f;
    ex.srcIds[d.name] = d.id;
    return true;
  };
  const addMediaItem = (a) => {
    const rest = ex.media.filter((m) => m.name !== a.name);
    if (rest.length >= LIMITS.media) { toast(t('aula.ed.tooMany', { n: LIMITS.media })); return false; }
    if (rest.reduce((n, m) => n + m.blob.size, a.blob.size) > LIMITS.mediaTotal) { toast(t('aula.ed.mediaTotal', { mb: LIMITS.mediaTotal / 1048576 }), { timeout: 9000 }); return false; }
    ex.media = [...rest, { name: a.name, type: a.type, blob: a.blob, src: a.id }];
    return true;
  };

  const row = (chosen, onToggle, ...children) => {
    const box = el('input', { type: 'checkbox' });
    box.checked = chosen;
    box.addEventListener('change', () => { onToggle(box.checked); drawFiles(); });
    return el('label', { class: 'aula-file' + (chosen ? ' on' : '') }, box, ...children);
  };
  const codeRow = (d) => {
    const chosen = ex.files.find((f) => f.name === d.name && ex.srcIds[f.name] === d.id);
    const r = row(!!chosen, (on) => {
      if (!on) { ex.files = ex.files.filter((f) => f !== chosen); return; }
      if (ex.files.some((f) => f.name === d.name)) { toast(t('aula.ed.dupName', { name: d.name })); return; }
      addCode(d);
    }, el('span', { class: 'nm', text: label(d) }));
    if (chosen) {
      const changed = normText(chosen.content) !== normText(d.text);
      r.append(el('span', { class: 'st', text: changed ? t('aula.ed.changed') : t('aula.ed.saved') }));
      if (changed) {
        const upd = el('button', { type: 'button', class: 'link-btn', text: t('aula.ed.update') });
        upd.addEventListener('click', (e) => { e.preventDefault(); chosen.content = d.text; drawFiles(); });
        r.append(upd);
      }
    }
    return r;
  };
  const thumb = (a) => {
    if (!/^image\//.test(a.type || '')) return el('span', { class: 'img-media', text: /^audio/.test(a.type) ? '\u266B' : '\u25B6' });
    const url = URL.createObjectURL(a.blob);
    urls.push(url);
    return el('img', { src: url, alt: '' });
  };
  function drawFiles() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    codeList.textContent = '';
    mediaList.textContent = '';
    for (const d of all) (/\.svg$/i.test(d.name) ? mediaList : codeList).append(codeRow(d));
    // Archivos que ya están en el ejercicio aunque su original se haya borrado del editor.
    for (const f of ex.files.filter((x) => !all.some((d) => d.id === ex.srcIds[x.name] && d.name === x.name))) {
      codeList.append(row(true, () => { ex.files = ex.files.filter((x) => x !== f); }, el('span', { class: 'nm', text: f.name }), el('span', { class: 'st', text: t('aula.ed.saved') })));
    }
    for (const a of assets) {
      const chosen = ex.media.find((m) => m.src === a.id);
      mediaList.append(row(!!chosen, (on) => {
        if (!on) { ex.media = ex.media.filter((m) => m !== chosen); return; }
        if (ex.media.some((m) => m.name === a.name)) { toast(t('aula.ed.dupName', { name: a.name })); return; }
        addMediaItem(a);
      }, thumb(a), el('span', { class: 'nm', text: label(a) }), el('span', { class: 'st', text: kb(a.size) })));
    }
    for (const m of ex.media.filter((x) => !assets.some((a) => a.id === x.src))) {
      mediaList.append(row(true, () => { ex.media = ex.media.filter((x) => x !== m); }, thumb(m), el('span', { class: 'nm', text: m.name }), el('span', { class: 'st', text: kb(m.blob.size) })));
    }
    if (!codeList.children.length) codeList.append(el('p', { class: 'hint', text: t('aula.ed.noCode') }));
    if (!mediaList.children.length) mediaList.append(el('p', { class: 'hint', text: t('aula.ed.noMedia') }));
  }

  // Archivos del equipo: se agregan al editor (cada uno en su sección) y quedan marcados para el ejercicio.
  // Van en una carpeta propia para no reemplazar otros con el mismo nombre.
  const attach = async (files) => {
    const folder = `${t('aula.ed.folder')}/${cleanFolder(title.value)}`;
    for (const file of files) {
      const name = cleanName(file.name);
      if (isMediaFile(file)) {
        if (!MEDIA_RE.test(name)) { toast(t('aula.ed.badType', { name })); continue; }
        const a = await api.addMedia(new File([file], name, { type: api.mediaType(name) }), { folder, given: false });
        if (a) { assets = await api.allAssets(); addMediaItem(a); }
        continue;
      }
      if (file.size > LIMITS.fileSize) { toast(t('aula.ed.codeTooBig', { name, kb: LIMITS.fileSize / 1000 })); continue; }
      const text = normText(await file.text());
      if (/\u0000/.test(text.slice(0, 4000))) { toast(t('file.binary', { name })); continue; }
      const prev = all.find((d) => d.name === name && (d.folder || '') === folder && d.text === text);
      const rec = prev ? null : await api.createDoc({ name, content: text, savedContent: text, folder });
      const d = prev || { id: rec.id, name, folder, text };
      if (!prev) all.push(d);
      addCode(d);
    }
    drawFiles();
    api.refreshDocList();
    api.refreshImages();
  };
  const addCodeBtn = el('button', { type: 'button', class: 'btn sm', text: t('aula.ed.addCode') });
  addCodeBtn.addEventListener('click', () => pickFiles('.html,.htm,.css,.js,.mjs,.json,.txt,.md,.svg,.csv,.xml,.php,.py,.java,.sql,.ts,.jsx,.tsx,text/*', true, attach));
  const addMediaBtn = el('button', { type: 'button', class: 'btn sm', text: t('aula.ed.addMedia') });
  addMediaBtn.addEventListener('click', () => pickFiles('image/*,audio/*,video/*', true, attach));
  const fileSection = el('div', { class: 'aula-attach' },
    el('div', { class: 'aula-attach-head' }, el('b', { text: t('side.docs') }), addCodeBtn), codeList,
    el('div', { class: 'aula-attach-head' }, el('b', { text: t('img.section') }), addMediaBtn), mediaList);
  fileSection.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); fileSection.classList.add('over'); } });
  fileSection.addEventListener('dragleave', (e) => { if (!fileSection.contains(e.relatedTarget)) fileSection.classList.remove('over'); });
  fileSection.addEventListener('drop', (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    fileSection.classList.remove('over');
    attach([...e.dataTransfer.files]);
  });
  drawFiles();

  // Pruebas
  const testList = el('div', { class: 'aula-tests' });
  const testResults = new Map();
  const drawTests = () => {
    testList.textContent = '';
    if (!ex.tests.length) testList.append(el('p', { class: 'hint', text: t('aula.ed.noTests') }));
    ex.tests.forEach((x, i) => {
      const type = el('select', { 'aria-label': t('aula.ed.type') }, ...TEST_TYPES.map((k) => el('option', { value: k, text: t('aula.type.' + k) })));
      type.value = x.type;
      type.addEventListener('change', () => {
        const next = { type: type.value, label: x.label };
        for (const k of FIELDS[type.value]) next[k] = x[k] ?? '';
        ex.tests[i] = next;
        testResults.clear();
        drawTests();
      });
      const del = el('button', { type: 'button', class: 'icon-x', title: t('aula.ed.delTest'), 'aria-label': t('aula.ed.delTest'), text: '×' });
      del.addEventListener('click', () => { ex.tests.splice(i, 1); testResults.clear(); drawTests(); });
      const r = testResults.get(i);
      const head = el('div', { class: 'aula-test-head' }, el('span', { class: 'num', text: String(i + 1) }), type,
        r ? el('span', { class: 'res ' + (r.ok ? 'ok' : 'fail'), text: r.ok ? '✓ ' + t('aula.passed') : '✗ ' + (r.got ? t('aula.got', { got: r.got }) : t('aula.failed')) }) : null, del);
      const grid = el('div', { class: 'aula-test-grid' });
      for (const k of FIELDS[x.type]) {
        const input = el(k === 'code' ? 'textarea' : 'input', k === 'code' ? { rows: '2', spellcheck: 'false' } : { type: k === 'n' ? 'number' : 'text', min: '1', spellcheck: 'false', autocomplete: 'off' });
        input.value = x[k] ?? '';
        // Algunos campos tienen su propio ejemplo (aula.ph.*) o su propia etiqueta (aula.f.*) según el tipo de prueba.
        const ph = { style: { value: 'styleValue' }, attr: { value: 'attrValue' }, source: { value: 'sourceValue', n: 'sourceN' } }[x.type]?.[k] || k;
        const lbl = { source: { value: 'sourceValue', n: 'sourceN' }, click: { selector: 'clickSelector' } }[x.type]?.[k] || k;
        input.placeholder = t('aula.ph.' + ph);
        input.addEventListener('input', () => { x[k] = input.value; });
        grid.append(field(t('aula.f.' + lbl), input));
      }
      const label = el('input', { type: 'text', placeholder: t('aula.ph.label'), value: x.label || '' });
      label.addEventListener('input', () => { x.label = label.value; });
      grid.append(field(t('aula.f.label'), label));
      testList.append(el('div', { class: 'aula-test' }, head, grid));
    });
  };
  drawTests();
  const addTest = el('button', { type: 'button', class: 'btn', text: '+ ' + t('aula.ed.addTest') });
  addTest.addEventListener('click', () => { ex.tests.push({ type: 'exists', selector: '' }); drawTests(); testList.lastElementChild?.querySelector('input')?.focus(); });

  // Los archivos del docente tal como están ahora. Si cambiaron desde que los marcó, son su solución:
  // se guarda una copia (solo en su navegador, no viaja en el enlace) para compararla al revisar.
  const solutionNote = el('p', { class: 'hint' });
  const drawSolutionNote = () => { solutionNote.textContent = ex.solution ? t('aula.ed.solutionSaved', { when: fmtTime(ex.solution.savedAt) }) : ''; };
  drawSolutionNote();
  const teacherDocs = async () => {
    const docs = [];
    for (const f of ex.files) {
      const d = await api.docText(ex.srcIds[f.name]);
      docs.push({ name: f.name, text: d ? d.text : f.content, id: d?.id });
    }
    const isSolution = docs.some((d, i) => normText(d.text) !== normText(ex.files[i].content));
    if (isSolution) { ex.solution = { files: docs.map((d) => ({ name: d.name, content: d.text })), savedAt: Date.now() }; drawSolutionNote(); }
    return { docs, isSolution };
  };
  const clean = (x) => validate({ mp: 'aula', title: 'x', tests: [x] }).tests[0];

  const tryBtn = el('button', { type: 'button', class: 'btn', text: t('aula.ed.try') });
  const trySummary = el('span', { class: 'aula-try' });
  tryBtn.addEventListener('click', async () => {
    if (!ex.tests.length) { toast(t('aula.ed.noTests')); return; }
    const { docs } = await teacherDocs();
    trySummary.textContent = t('aula.checking');
    const results = await runTests(docs, ex.tests.map(clean));
    testResults.clear();
    results.forEach((r, i) => testResults.set(i, r));
    trySummary.textContent = t('aula.score', { ok: score(results), total: results.length });
    drawTests();
  });

  const genBtn = el('button', { type: 'button', class: 'btn', text: t('aula.ed.generate') });
  genBtn.addEventListener('click', async () => {
    if (!ex.files.length) { toast(t('aula.ed.needFiles')); return; }
    const { docs, isSolution } = await teacherDocs();
    if (!isSolution) { toast(t('aula.ed.genNeedSolution'), { timeout: 9000 }); return; }
    genBtn.disabled = true;
    trySummary.textContent = t('aula.ed.generating');
    const proposed = generateTests(docs).map(clean).filter(Boolean).filter((x) => !ex.tests.some((y) => sameTest(clean(y), x)));
    // Solo se agregan las pruebas que pasan con la solución: así no se cuela un error del generador.
    const results = proposed.length ? await runTests(docs, proposed) : [];
    const good = proposed.filter((_, i) => results[i]?.ok);
    const room = Math.max(0, LIMITS.tests - ex.tests.length);
    const added = good.slice(0, room);
    ex.tests.push(...added);
    testResults.clear();
    genBtn.disabled = false;
    trySummary.textContent = t('aula.ed.generated', { n: added.length })
      + (proposed.length - good.length ? ' ' + t('aula.ed.genDropped', { n: proposed.length - good.length }) : '')
      + (good.length > added.length ? ' ' + t('aula.ed.genLimit', { n: LIMITS.tests }) : '');
    drawTests();
  });

  let clearArmed = null;
  const clearBtn = el('button', { type: 'button', class: 'link-btn', text: t('aula.ed.clearTests') });
  clearBtn.addEventListener('click', () => {
    if (!ex.tests.length) return;
    if (!clearArmed) {
      clearBtn.textContent = t('aula.ed.clearConfirm');
      clearArmed = setTimeout(() => { clearArmed = null; clearBtn.textContent = t('aula.ed.clearTests'); }, 4000);
      return;
    }
    clearTimeout(clearArmed); clearArmed = null;
    clearBtn.textContent = t('aula.ed.clearTests');
    ex.tests = []; testResults.clear(); trySummary.textContent = ''; drawTests();
  });

  const exam = el('input', { type: 'checkbox', checked: true, disabled: true });
  const blockPaste = el('input', { type: 'checkbox', checked: true, disabled: true });
  ex.exam = true; ex.blockPaste = true;

  const collect = () => {
    ex.title = title.value.trim();
    ex.instructions = instr.innerHTML;
    ex.instrHtml = true;
    ex.exam = true;
    ex.blockPaste = true;
    // Se descartan las pruebas con campos obligatorios vacíos (en "atributo" el valor es opcional).
    ex.tests = ex.tests.filter((x) => FIELDS[x.type].every((k) => OPTIONAL[x.type]?.includes(k) || String(x[k] ?? '').trim() !== ''));
  };
  const ready = () => {
    collect();
    if (!ex.title) { toast(t('aula.ed.needTitle')); title.focus(); return false; }
    if (ex.instructions.length > LIMITS.instructions) { toast(t('aula.ed.instrBig'), { timeout: 10000 }); return false; }
    return true;
  };
  const store = async () => {
    const list = (await loadMine()).filter((x) => x.id !== ex.id);
    list.unshift({ ...structuredClone(ex), savedAt: Date.now() });
    await saveMine(list.slice(0, 100));
  };

  const fileBtn = el('button', { type: 'button', class: 'btn primary', text: t('aula.ed.export') });
  fileBtn.addEventListener('click', async () => {
    if (!ready()) return;
    fileBtn.disabled = true;
    try {
      await store();
      api.downloadBlob(await exerciseFile(ex), slug(ex.title) + '.mpaula');
      toast(t('aula.ed.exported', { files: ex.files.length, media: ex.media.length }), { timeout: 5000 });
    } catch (err) { toast(err.message, { timeout: 9000 }); }
    fileBtn.disabled = false;
  });
  const saveBtn = el('button', { type: 'button', class: 'btn', text: t('ui.save') });
  saveBtn.addEventListener('click', async () => { collect(); if (!ex.title) { toast(t('aula.ed.needTitle')); return; } await store(); toast(t('aula.ed.savedMine')); });
  const closeBtn = el('button', { type: 'button', class: 'btn', text: t('ui.close') });

  const box = el('div', { class: 'modal wide aula-editor', role: 'dialog', 'aria-label': t('aula.ed.title') },
    el('h2', { text: existing ? t('aula.ed.editTitle') : t('aula.ed.title') }),
    el('div', { class: 'aula-scroll' },
      el('section', {}, el('h3', { text: '1. ' + t('aula.ed.s1') }),
        field(t('aula.ed.name'), title),
        el('div', { class: 'aula-field' }, el('label', { class: 'lbl', for: 'aulaInstrInput', text: t('aula.ed.instr') }), fmtBar, instr,
          el('span', { class: 'hint', text: t('aula.ed.instrHint') }), preview)),
      el('section', {}, el('h3', { text: '2. ' + t('aula.ed.s2') }),
        el('p', { class: 'hint', text: t('aula.ed.filesHint2') }), fileSection),
      el('section', { class: 'mas-exam-section' }, el('h3', { text: '3. ' + t('aula.ed.examTitle') }),
        el('p', { class: 'hint', text: t('aula.ed.examHint') }),
        el('label', { class: 'aula-check mas-fixed-setting' }, blockPaste, el('span', {}, el('b', { text: t('aula.ed.pasteFixed') }), el('span', { class: 'hint', text: t('aula.ed.always') }))),
        el('label', { class: 'aula-check mas-fixed-setting' }, exam, el('span', {}, el('b', { text: t('aula.ed.exam') }), el('span', { class: 'hint', text: t('aula.ed.always') })))),
      el('section', {}, el('h3', { text: '4. ' + t('aula.ed.exportTitle') }),
        el('p', { class: 'hint', text: t('aula.ed.exportHint') }),
        el('div', { class: 'row' }, fileBtn))),
    el('div', { class: 'actions' }, saveBtn, closeBtn));
  const close = openModal(box);
  closeBtn.addEventListener('click', async () => { collect(); if (ex.title) await store(); close(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.tagName !== 'SELECT') closeBtn.click(); });
  title.focus();
}

// Un .mpaula que el docente ya tenía vuelve a My exercises sin abrirlo como alumno.
// Sus archivos se copian al editor (carpeta Exercises) para poder seguir cambiándolos.
async function importExercise(file) {
  let ex;
  try { ex = validate(JSON.parse(await file.text())); }
  catch { toast(t('aula.badFile', { name: file.name }), { timeout: 8000 }); return; }
  const folder = `${t('aula.ed.folder')}/${cleanFolder(ex.title)}`;
  const docs = await api.allDocs();
  ex.srcIds = {};
  for (const f of ex.files) {
    const same = docs.find((d) => d.name === f.name && (d.folder || '') === folder && normText(d.text) === f.content);
    const id = same ? same.id : (await api.createDoc({ name: f.name, content: f.content, savedContent: f.content, folder })).id;
    ex.srcIds[f.name] = id;
  }
  for (const m of ex.media) {
    const a = await api.addMedia(new File([m.blob], m.name, { type: m.type }), { folder, given: false });
    if (a) m.src = a.id;
  }
  const list = (await loadMine()).filter((x) => x.id !== ex.id);
  list.unshift({ ...ex, savedAt: Date.now() });
  await saveMine(list.slice(0, 100));
  api.refreshDocList();
  api.refreshImages();
  toast(t('aula.x.imported', { title: ex.title }), { timeout: 8000 });
  await editor(list[0]);
}

async function myExercises() {
  const list = await loadMine();
  if (!list.length) { toast(t('aula.mine.none')); return; }
  const box = el('div', { class: 'modal wide' }, el('h2', { text: t('aula.mine.title') }));
  const wrap = el('div', { class: 'aula-mine' });
  let close;
  for (const ex of list) {
    const open = el('button', { type: 'button', class: 'btn', text: t('aula.mine.edit') });
    open.addEventListener('click', () => { close(); editor(ex); });
    const del = el('button', { type: 'button', class: 'btn', text: t('docs.removeOk') });
    del.addEventListener('click', async () => {
      const ok = await confirmModal({ title: t('aula.mine.delTitle', { title: ex.title }), text: t('aula.mine.delText') });
      if (!ok) { myExercises(); return; }
      await saveMine((await loadMine()).filter((x) => x.id !== ex.id));
      myExercises();
    });
    wrap.append(el('div', { class: 'aula-mine-row' },
      el('div', {}, el('b', { text: ex.title || '—' }), el('span', { class: 'hint', text: t('aula.mine.meta', { files: ex.files.length + (ex.media?.length || 0), date: fmtTime(ex.savedAt) }) })),
      el('div', { class: 'row' }, open, del)));
  }
  const closeBtn = el('button', { class: 'btn primary', text: t('ui.close') });
  box.append(wrap, el('div', { class: 'actions' }, closeBtn));
  close = openModal(box);
  closeBtn.addEventListener('click', () => close());
}

/* ---------------- docente: revisar entregas ---------------- */

const REGISTER_LABELS = {
  regName: ['Name', 'Nombre', 'Nome', 'Nom'],
  regDate: ['Submitted', 'Fecha de entrega', 'Data de entrega', 'Date de remise'],
  regTitle: ['Assignment', 'Ejercicio', 'Exercício', 'Exercice'],
};

async function importTeacherKeyFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.mp !== 'aula-teacher-key' || data.v !== 1 || !data.keyId || !data.record?.cipher || !data.record?.salt || !data.record?.iv) throw new Error(t('aula.x.backupBad'));
    await db.set(TEACHER_KEY_PREFIX + data.keyId, data.record);
    toast(t('aula.x.backupOk'));
  } catch (err) { toast(err.message || t('aula.x.backupFail'), { timeout: 8000 }); }
}

async function parseSubmissions(files) {
  const found = [];
  const bad = [];
  const dec = new TextDecoder();
  for (const file of files) {
    try {
      const entries = await readZip(file);
      const reg = entries.find((e) => e.path.split('/').pop().toLowerCase() === 'register.txt');
      if (reg) {
        const text = dec.decode(reg.bytes);
        // register.txt se escribe en el idioma del alumno: se aceptan las etiquetas de los cuatro idiomas.
        const pick = (key) => {
          for (const label of key === 'ID' ? ['ID'] : REGISTER_LABELS[key]) {
            const v = text.match(new RegExp('^' + label + ':\\s*(.*)$', 'im'))?.[1]?.trim();
            if (v) return v;
          }
          return '';
        };
        const studentCode = pick('ID');
        const student = pick('regName');
        const dateText = pick('regDate');
        const submittedAt = Date.parse(dateText) || file.lastModified || Date.now();
        if (!studentCode || !student) throw new Error(t('aula.x.regBad'));
        const rest = entries.filter((e) => e.path !== reg.path && !e.dir).map((e) => ({ name: cleanName(e.path.split('/').pop()), bytes: e.bytes }));
        const own = rest.filter((e) => !MEDIA_RE.test(e.name)).map((e) => ({ name: e.name, text: dec.decode(e.bytes) }));
        const media = rest.filter((e) => MEDIA_RE.test(e.name)).map((e) => new File([e.bytes], e.name, { type: api.mediaType(e.name) }));
        const title = pick('regTitle') || file.name.replace(/\.zip$/i, '').replace(/[-_]/g, ' ');
        found.push({
          meta: { student, studentCode, submittedAt },
          ex: { id: `${file.name}:${studentCode}`, title },
          files: own,
          media,
          intact: true,
          source: file.name,
          originalZip: file,
        });
        continue;
      }
      // Backward compatibility for earlier Multipad submissions.
      const encrypted = entries.find((e) => e.path.split('/').pop() === 'entrega.cifrada.json');
      if (encrypted) {
        const envelope = JSON.parse(dec.decode(encrypted.bytes));
        const payload = await decryptSubmission(envelope);
        const m = payload.meta; const own = payload.files || []; const ex = validate(m.exercise);
        found.push({ meta: m, ex, files: own, intact: true, source: file.name, originalZip: file });
        continue;
      }
      const legacy = entries.find((e) => e.path.split('/').pop() === 'entrega.json');
      if (legacy) {
        const m = JSON.parse(dec.decode(legacy.bytes));
        const dir = legacy.path.slice(0, legacy.path.length - 'entrega.json'.length);
        const own = (m.files || []).map((name) => {
          const e = entries.find((x) => x.path === dir + name);
          return { name: cleanName(name), text: e ? dec.decode(e.bytes) : '' };
        });
        const ex = validate(m.exercise);
        found.push({ meta: m, ex, files: own, intact: true, source: file.name, originalZip: file });
        continue;
      }
      throw new Error(t('aula.x.regNotFound'));
    } catch (err) { bad.push(`${file.name}: ${err.message || t('aula.x.zipBad')}`); }
  }
  return { found, bad };
}

async function openSubmission(s) {
  const folder = `${cleanFolder(t('aula.x.subsFolder'))}/${cleanFolder(s.ex.title)}/${cleanFolder(s.meta.student)}`;
  const existing = (await api.allDocs()).filter((d) => (d.folder || '') === folder);
  let firstId = null;
  let htmlId = null;
  for (const f of s.files) {
    let doc = existing.find((d) => d.name === f.name && d.text === f.text);
    if (!doc) {
      const rec = await api.createDoc({ name: f.name, content: f.text, savedContent: f.text, folder });
      doc = { id: rec.id, name: f.name };
    }
    firstId = firstId || doc.id;
    if ((!htmlId && /\.html?$/i.test(f.name)) || /^index\.html?$/i.test(f.name)) htmlId = doc.id;
  }
  for (const f of s.media || []) await api.addMedia(f, { folder });
  firstId = htmlId || firstId;
  api.refreshDocList();
  if (firstId) await api.showDoc(firstId);
  return folder;
}

function csv(rows) {
  return rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
}

async function review() {
  // Por defecto no se pide contraseña. Solo si el servidor tiene configurado MULTIPAD_TEACHER_PASSWORD
  // (responde 401) se solicita una vez.
  let teacherPassword = '';
  // Comprobación previa (antes de abrir el panel, para que el aviso de contraseña no tape ni cierre el panel).
  let firstResult = null;
  try { firstResult = await cloudRequest('list', {}); }
  catch (err) {
    if (err.status === 401) {
      const pw = await promptModal({
        title: t('aula.x.accessTitle'),
        text: t('aula.x.accessText'),
        placeholder: t('aula.x.accessPh'), inputType: 'password', okLabel: t('aula.x.continue'),
      });
      if (!pw) return;
      teacherPassword = pw;
      try { firstResult = await cloudRequest('list', { teacher_password: pw }); }
      catch (err2) { toast(t('aula.x.loadFail', { msg: err2.message }), { timeout: 12000 }); return; }
    }
    // Otros errores (red, función no desplegada...) se muestran dentro del panel.
  }
  const box = el('div', { class: 'modal wide aula-review', role: 'dialog' }, el('h2', { text: t('aula.rev.title') }));
  const intro = el('p', { class: 'hint', text: t('aula.x.autoUpdate') });
  const refreshBtn = el('button', { type: 'button', class: 'btn primary', text: t('aula.x.refresh') });
  const drop = el('div', { class: 'aula-drop' }, intro, el('div', { class: 'row' }, refreshBtn));
  const table = el('div', { class: 'aula-table-wrap' });
  const closeBtn = el('button', { type: 'button', class: 'btn', text: t('ui.close') });
  box.append(el('div', { class: 'aula-scroll' }, drop, table), el('div', { class: 'actions' }, closeBtn));
  const close = openModal(box);
  let timer = null;
  let closed = false;
  closeBtn.addEventListener('click', () => { closed = true; if (timer) clearInterval(timer); close(); });

  const draw = (subs) => {
    table.textContent = '';
    if (!subs.length) { table.append(el('p', { class: 'hint', text: t('aula.x.none') })); return; }
    const tbl = el('table', { class: 'aula-table' },
      el('thead', {}, el('tr', {},
        el('th', { text: 'ID' }), el('th', { text: t('aula.x.colName') }),
        el('th', { text: t('aula.x.colDate') }), el('th', { text: t('aula.x.colFile') }), el('th', { text: t('aula.x.colActions') }))));
    const tb = el('tbody');
    for (const sub of subs) {
      const downloadBtn = el('button', { type: 'button', class: 'btn sm', text: t('aula.x.downloadZip') });
      const openBtn = el('button', { type: 'button', class: 'btn sm', text: t('aula.x.openFiles') });
      const getZip = async () => {
        downloadBtn.disabled = true; openBtn.disabled = true;
        try { return await cloudDownload(sub.id, teacherPassword); }
        finally { downloadBtn.disabled = false; openBtn.disabled = false; }
      };
      downloadBtn.addEventListener('click', async () => {
        try { const blob = await getZip(); api.downloadBlob(blob, sub.file_name || t('aula.x.zipDefault')); }
        catch (err) { toast(err.message || t('aula.x.downloadFail'), { timeout: 9000 }); }
      });
      openBtn.addEventListener('click', async () => {
        try {
          const blob = await getZip();
          const file = new File([blob], sub.file_name || t('aula.x.zipDefault'), { type: 'application/zip', lastModified: Date.parse(sub.submitted_at) || Date.now() });
          const parsed = await parseSubmissions([file]);
          if (!parsed.found.length) throw new Error(parsed.bad.join('; ') || t('aula.x.regBad'));
          await openSubmission(parsed.found[0]);
          if (timer) clearInterval(timer); closed = true; close();
          toast(t('aula.x.opened'));
        } catch (err) { toast(err.message || t('aula.x.openFail'), { timeout: 9000 }); }
      });
      tb.append(el('tr', {},
        el('td', { text: sub.student_id || '—' }),
        el('td', { text: sub.student_name || '—' }),
        el('td', { text: fmtTime(Date.parse(sub.created_at || sub.submitted_at)), title: t('aula.x.zipMade', { time: fmtTime(Date.parse(sub.submitted_at)) }) }),
        el('td', { text: sub.file_name || t('aula.x.zipDefault') }),
        el('td', { class: 'acts' }, downloadBtn, openBtn)));
    }
    tbl.append(tb); table.append(tbl);
  };

  const refresh = async (quiet = false) => {
    if (closed) return;
    if (!quiet) { refreshBtn.disabled = true; intro.textContent = t('aula.x.checking'); }
    try {
      const result = await cloudRequest('list', teacherPassword ? { teacher_password: teacherPassword } : {});
      draw(Array.isArray(result.submissions) ? result.submissions : []);
      intro.textContent = t('aula.x.count', { n: result.submissions?.length || 0 });
    } catch (err) {
      intro.textContent = t('aula.x.loadFail', { msg: err.message });
    } finally { refreshBtn.disabled = false; }
  };
  refreshBtn.addEventListener('click', () => refresh(false));
  if (firstResult) {
    draw(Array.isArray(firstResult.submissions) ? firstResult.submissions : []);
    intro.textContent = t('aula.x.count', { n: firstResult.submissions?.length || 0 });
  } else await refresh(false);
  timer = setInterval(() => refresh(true), 15000);
}

/* ---------------- docente: comparar con la solución ---------------- */

// Diferencias por líneas (subsecuencia común más larga). Con loose, se ignoran sangrías y espacios de más.
export function diffLines(a, b, loose = true) {
  const A = a.split('\n'), B = b.split('\n');
  const k = (s) => (loose ? s.replace(/\s+/g, ' ').trim() : s);
  const ka = A.map(k), kb = B.map(k);
  const n = A.length, m = B.length;
  if (n * m > 9e6) return null;
  const L = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i * (m + 1) + j] = ka[i] === kb[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && ka[i] === kb[j]) ops.push({ op: '=', a: i, b: j, l: A[i++], r: B[j++] });
    else if (j < m && (i >= n || L[i * (m + 1) + j + 1] >= L[(i + 1) * (m + 1) + j])) ops.push({ op: '+', b: j, r: B[j++] });
    else ops.push({ op: '-', a: i, l: A[i++] });
  }
  // Une un bloque de líneas quitadas con el de agregadas que le sigue: se muestran en la misma fila.
  const rows = [];
  for (let x = 0; x < ops.length;) {
    if (ops[x].op === '=') { rows.push(ops[x++]); continue; }
    const del = [], add = [];
    while (x < ops.length && ops[x].op !== '=') (ops[x].op === '-' ? del : add).push(ops[x++]);
    for (let y = 0; y < Math.max(del.length, add.length); y++) {
      const d = del[y], p = add[y];
      rows.push({ op: d && p ? '~' : d ? '-' : '+', a: d?.a, b: p?.b, l: d?.l, r: p?.r });
    }
  }
  return rows;
}

// Marca la parte distinta de dos líneas parecidas (lo que queda entre el inicio y el final en común).
function markedLine(text, other) {
  if (other == null) return [document.createTextNode(text)];
  let p = 0;
  while (p < text.length && p < other.length && text[p] === other[p]) p++;
  let s = 0;
  while (s < text.length - p && s < other.length - p && text[text.length - 1 - s] === other[other.length - 1 - s]) s++;
  const mid = text.slice(p, text.length - s);
  return [document.createTextNode(text.slice(0, p)), mid ? el('mark', { text: mid }) : '', document.createTextNode(text.slice(text.length - s))];
}

async function solutionFor(ex) {
  return (await loadMine()).find((x) => x.id === ex.id && x.solution)?.solution || null;
}

function compare(s, solution, back) {
  const names = [...new Set([...s.files.map((f) => f.name), ...solution.files.map((f) => f.name)])];
  let file = names.findIndex((n) => /\.html?$/i.test(n));
  if (file < 0) file = 0;
  let loose = true, onlyDiff = true;
  const box = el('div', { class: 'modal wide aula-compare', role: 'dialog' }, el('h2', { text: t('aula.cmp.title', { name: s.meta.student }) }));
  const tabs = el('div', { class: 'aula-rp-tabs' });
  const summary = el('p', { class: 'aula-cmp-sum' });
  const looseBox = el('input', { type: 'checkbox', checked: true });
  const onlyBox = el('input', { type: 'checkbox', checked: true });
  looseBox.addEventListener('change', () => { loose = looseBox.checked; draw(); });
  onlyBox.addEventListener('change', () => { onlyDiff = onlyBox.checked; draw(); });
  const opts = el('div', { class: 'row aula-cmp-opts' },
    el('label', { class: 'aula-check inline' }, looseBox, el('span', { text: t('aula.cmp.loose') })),
    el('label', { class: 'aula-check inline' }, onlyBox, el('span', { text: t('aula.cmp.only') })));
  const wrap = el('div', { class: 'aula-cmp-wrap' });
  const closeBtn = el('button', { type: 'button', class: 'btn primary', text: t('ui.close') });
  box.append(tabs, opts, summary, wrap, el('p', { class: 'hint', text: t('aula.cmp.legend') }), el('div', { class: 'actions' }, closeBtn));

  const draw = () => {
    tabs.textContent = '';
    names.forEach((n, i) => {
      const b = el('button', { type: 'button', class: 'aula-rp-tab' + (i === file ? ' on' : ''), text: n });
      b.addEventListener('click', () => { file = i; draw(); });
      tabs.append(b);
    });
    const name = names[file];
    const mine = s.files.find((f) => f.name === name);
    const sol = solution.files.find((f) => f.name === name);
    wrap.textContent = '';
    if (!mine || !sol) { summary.textContent = t(mine ? 'aula.cmp.noSolutionFile' : 'aula.cmp.noStudentFile', { file: name }); return; }
    const rows = diffLines(mine.text, sol.content, loose);
    if (!rows) { summary.textContent = t('aula.cmp.tooBig'); return; }
    const changed = rows.filter((r) => r.op !== '=').length;
    summary.textContent = changed ? t('aula.cmp.sum', { n: changed }) : t('aula.cmp.same');
    summary.className = 'aula-cmp-sum' + (changed ? '' : ' ok');
    const tbl = el('table', { class: 'aula-cmp' },
      el('colgroup', {}, el('col', { class: 'n' }), el('col'), el('col', { class: 'n' }), el('col')),
      el('thead', {}, el('tr', {}, el('th', { colspan: '2', text: t('aula.cmp.student', { name: s.meta.student }) }), el('th', { colspan: '2', text: t('aula.cmp.solution') }))));
    const tb = el('tbody');
    const show = rows.map((r, i) => !onlyDiff || r.op !== '=' || rows.slice(Math.max(0, i - 2), i + 3).some((x) => x.op !== '='));
    for (let i = 0; i < rows.length; i++) {
      if (!show[i]) {
        let j = i;
        while (j < rows.length && !show[j]) j++;
        tb.append(el('tr', { class: 'gap' }, el('td', { colspan: '4', text: t('aula.cmp.hidden', { n: j - i }) })));
        i = j - 1;
        continue;
      }
      const r = rows[i];
      const cls = { '=': '', '-': 'del', '+': 'add', '~': 'chg' }[r.op];
      tb.append(el('tr', { class: cls },
        el('td', { class: 'n', text: r.a != null ? String(r.a + 1) : '' }),
        el('td', { class: 'l' }, ...(r.l != null ? (r.op === '~' ? markedLine(r.l, r.r) : [r.l]) : [])),
        el('td', { class: 'n', text: r.b != null ? String(r.b + 1) : '' }),
        el('td', { class: 'r' }, ...(r.r != null ? (r.op === '~' ? markedLine(r.r, r.l) : [r.r]) : []))));
    }
    tbl.append(tb);
    wrap.append(tbl);
  };
  draw();
  const close = openModal(box);
  closeBtn.addEventListener('click', () => { close(); back?.(); });
}

/* ---------------- docente: reproducir cómo se escribió ---------------- */

function replay(s, back) {
  const m = s.meta;
  const hist = m.history;
  const names = hist?.files || s.ex.files.map((f) => f.name);
  const starts = names.map((n) => s.ex.files.find((f) => f.name === n)?.content ?? '');
  const events = hist?.events || [];
  const box = el('div', { class: 'modal wide aula-replay', role: 'dialog' }, el('h2', { text: t('aula.rp.title', { name: m.student }) }));
  const closeBtn = el('button', { type: 'button', class: 'btn primary', text: t('ui.close') });
  if (!events.length) {
    box.append(el('p', { class: 'aula-hint', text: hist ? t('aula.rp.empty') : t('aula.rp.none') }), el('div', { class: 'actions' }, closeBtn));
    const close = openModal(box); closeBtn.addEventListener('click', () => { close(); back?.(); });
    return;
  }
  const w = m.writing || statsFrom(events, 0);
  const tabs = el('div', { class: 'aula-rp-tabs' });
  const code = el('pre', { class: 'aula-rp-code' });
  const slider = el('input', { type: 'range', min: '0', max: String(events.length), value: '0', 'aria-label': t('aula.rp.position') });
  const play = el('button', { type: 'button', class: 'btn primary', text: t('aula.rp.play') });
  const speed = el('select', { 'aria-label': t('aula.rp.speed') }, ...[1, 4, 16].map((x) => el('option', { value: String(x), text: `${x}×` })));
  speed.value = '4';
  const clock = el('span', { class: 'aula-rp-clock' });
  const kindLabel = el('span', { class: 'aula-rp-kind' });
  const totalMs = events[events.length - 1][4] ?? events[events.length - 1][0];
  let pos = 0, file = events[0][1], contents = [...starts], timer = null;

  const apply = (c, ev) => {
    let text = c[ev[1]];
    for (const [fa, ta, ins] of [...ev[3]].reverse()) text = text.slice(0, fa) + ins + text.slice(ta);
    c[ev[1]] = text;
  };
  const stateAt = (n) => { const c = [...starts]; for (let i = 0; i < n; i++) apply(c, events[i]); return c; };
  const fmt = (ms) => { const sec = Math.round(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const draw = () => {
    tabs.textContent = '';
    names.forEach((n, i) => {
      const b = el('button', { type: 'button', class: 'aula-rp-tab' + (i === file ? ' on' : ''), text: n });
      b.addEventListener('click', () => { file = i; draw(); });
      tabs.append(b);
    });
    const last = events[pos - 1];
    code.textContent = '';
    const text = contents[file];
    if (last && last[1] === file && last[3].length === 1 && last[3][0][2]) {
      const [fa, , ins] = last[3][0];
      code.append(document.createTextNode(text.slice(0, fa)), el('mark', { class: 'k-' + last[2], text: ins }), document.createTextNode(text.slice(fa + ins.length)));
    } else code.textContent = text;
    code.querySelector('mark')?.scrollIntoView({ block: 'nearest' });
    slider.value = String(pos);
    clock.textContent = t('aula.rp.time', { t: fmt(last ? last[0] : 0), total: fmt(totalMs) });
    kindLabel.textContent = last ? t('aula.rp.k.' + last[2]) : '';
    kindLabel.className = 'aula-rp-kind' + (last && (last[2] === 'x' || last[2] === 'b') ? ' warn' : '');
  };
  const step = () => {
    if (pos >= events.length) { stop(); return; }
    apply(contents, events[pos]);
    file = events[pos][1];
    pos++;
    draw();
    const next = events[pos];
    if (!next) { stop(); return; }
    const gap = Math.min(1200, Math.max(40, next[0] - (events[pos - 1][4] ?? events[pos - 1][0])));
    timer = setTimeout(step, gap / Number(speed.value));
  };
  const stop = () => { clearTimeout(timer); timer = null; play.textContent = t('aula.rp.play'); };
  play.addEventListener('click', () => {
    if (timer) { stop(); return; }
    if (pos >= events.length) { pos = 0; contents = [...starts]; }
    play.textContent = t('aula.rp.pause');
    step();
  });
  slider.addEventListener('input', () => { stop(); pos = Number(slider.value); contents = stateAt(pos); if (pos) file = events[pos - 1][1]; draw(); });

  // ¿El historial reproduce exactamente el código entregado?
  const final = stateAt(events.length);
  const matches = names.every((n, i) => normText(final[i]) === normText(s.files.find((f) => f.name === n)?.text ?? ''));
  const stats = el('p', { class: 'aula-hint', text: t('aula.rp.stats', { typed: w.typed, moved: w.moved, external: w.external, deleted: w.deleted, pct: w.handPct }) });
  const check = el('p', { class: 'aula-hint ' + (matches && !hist.truncated ? 'ok' : 'warn'), text: hist.truncated ? t('aula.rp.truncated') : matches ? t('aula.rp.match') : t('aula.rp.mismatch') });
  box.append(stats, check, tabs, code,
    el('div', { class: 'aula-rp-controls' }, play, slider, speed, clock), kindLabel,
    el('p', { class: 'aula-hint', text: t('aula.rp.legend') }),
    el('div', { class: 'actions' }, closeBtn));
  const close = openModal(box);
  closeBtn.addEventListener('click', () => { stop(); close(); back?.(); });
  draw();
}

/* ---------------- menú e inicio ---------------- */

export function menuItems() {
  // Una sesión activa presenta exclusivamente las acciones del alumno.
  if (active) return [
    { label: t('aula.instructions'), action: () => openDrawer('instructions') },
    { label: t('aula.submit'), action: () => submit() },
    { label: t('aula.changeName'), action: () => changeName() },
    { label: t('aula.leave'), action: () => leaveExercise() },
  ];
  return [
    { title: t('aula.menu.teacher') },
    { label: t('aula.menu.create'), action: () => editor() },
    { label: t('aula.menu.mine'), action: () => myExercises() },
    { label: t('aula.x.importMenu'), action: () => pickFiles('.mpaula,application/json', false, (f) => importExercise(f[0])) },
    { label: t('aula.menu.review'), action: () => review() },
    'sep',
    { title: t('aula.menu.student') },
    { label: t('aula.menu.open'), action: () => pickFiles('.mpaula,application/json', false, (f) => openExerciseFile(f[0])) },
  ];
}

async function changeName() {
  const identity = await askStudentIdentity(true);
  if (identity && active) { active.name = identity.name; active.studentCode = identity.code; await saveActive(); renderBar(); }
}

export async function initAula(a) {
  api = a;
  // Al abrir Multipad no se reanuda ningún ejercicio. La sesión queda guardada y continúa cuando el alumno
  // vuelve a abrir el mismo .mpaula. Si solo se recargó la página, el ejercicio sigue donde estaba.
  active = (await db.get(ACTIVE_KEY)) || null;
  if (active && active.ex?.id !== sessionStorage.getItem(OPEN_KEY)) {
    pausedDocs = Object.values(active.docIds || {});
    active = null;
  }
  if (active) {
    try { active.ex = validate({ ...active.ex, instructions: active.ex.instructions || (await db.get(INSTR_KEY)) || '' }); } catch { active = null; }
  }

  $('#aulaBtnInstr').addEventListener('click', () => toggleDrawer('instructions'));
  $('#aulaBtnCheck').hidden = true;
  $('#aulaBtnSubmit').addEventListener('click', () => submit());
  $('#aulaDrawerClose').addEventListener('click', () => closeDrawer());
  $('#aulaDrawerWide').addEventListener('click', () => {
    const wide = $('#aulaDrawer').classList.toggle('wide');
    $('#aulaDrawerWide').setAttribute('aria-pressed', String(wide));
  });
  $('#aulaStudent').addEventListener('click', () => changeName());
  $('#aulaMore').addEventListener('click', () => {
    const r = $('#aulaMore').getBoundingClientRect();
    api.showMenu([
      { label: t('aula.changeName'), action: () => changeName() },
      { label: t('aula.menu.open'), action: () => pickFiles('.mpaula,application/json', false, (f) => openExerciseFile(f[0])) },
      'sep',
      { label: t('aula.leave'), action: () => leaveExercise() },
    ], { x: r.right - 220, y: r.bottom + 2 }, $('#aulaMore'));
  });


  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') markAway(); else markBack(); });
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) markAway(); }, 0));
  window.addEventListener('focus', () => markBack());
  window.addEventListener('hashchange', () => openFromHash());
  window.addEventListener('pagehide', () => { if (active) db.set(ACTIVE_KEY, storedActive()); });

  // Tiempo activo: cuenta mientras la ventana está visible y con el foco.
  setInterval(() => {
    if (!active || document.visibilityState !== 'visible' || !document.hasFocus()) return;
    active.activeMs += 5000;
    saveActiveSoon();
    $('#aulaTime').textContent = t('aula.minutes', { n: fmtMin(active.activeMs) });
  }, 5000);

  renderBar();
}

// Se llama al terminar de arrancar la app, cuando los paneles ya existen.
export const openPending = () => openFromHash();

export const aulaRefresh = () => { renderBar(); if (!$('#aulaDrawer').hidden) openDrawer(drawerTab); };
