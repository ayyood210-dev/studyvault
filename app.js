import * as pdfjs from './pdf.min.mjs';
import { allDocs, putDoc, getFile, addDoc, removeDoc } from './db.js';
pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';

const $ = id => document.getElementById(id);
const load = async blob => pdfjs.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false });
const mb = n => (n / 1048576).toFixed(1) + ' MB';
const progress = d => d.lastPage ? Math.round(d.lastPage / d.pages * 100) : 0;
const say = m => $('status').textContent = m;

async function refresh() {
  const all = await allDocs();
  const q = $('search').value.trim().toLowerCase();
  const by = {
    recent: (a, b) => (b.opened || b.added) - (a.opened || a.added),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
    date: (a, b) => b.added - a.added,
    size: (a, b) => b.size - a.size,
    progress: (a, b) => progress(b) - progress(a)
  }[$('sort').value];
  const shown = all.filter(d => d.name.toLowerCase().includes(q)).sort(by);
  $('list').replaceChildren(...shown.map(card));
  if (!shown.length) $('list').textContent = all.length ? 'No file matches this search.' : 'Your library is empty. Tap “Add PDFs” to start.';
}

function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

function card(d) {
  const spine = el('div', { className: 'spine' });
  spine.style.setProperty('--p', progress(d) + '%');
  return el('li', { className: 'doc' }, spine, el('div', { className: 'info' },
    el('button', { className: 'open', dir: 'auto', textContent: d.name, onclick: () => openDoc(d) }),
    el('small', { textContent: `${d.pages} pages, ${mb(d.size)}, ${progress(d)}% read` }),
    el('div', { className: 'actions' },
      el('button', { textContent: 'Rename', onclick: async () => {
        const name = prompt('New name', d.name)?.trim();
        if (name) { await putDoc({ ...d, name }); refresh(); }
      } }),
      el('button', { textContent: 'Delete', onclick: async () => {
        if (confirm(`Delete “${d.name}” from StudyVault?`)) { await removeDoc(d.id); refresh(); }
      } }))));
}

$('file').onchange = async e => {
  const files = [...e.target.files], failed = [];
  e.target.value = '';
  navigator.storage?.persist?.();
  for (const [i, f] of files.entries()) {
    say(`Importing ${i + 1} of ${files.length}: ${f.name}`);
    let task;
    try {
      const existing = await allDocs();
      const base = f.name.replace(/\.pdf$/i, '');
      let name = base;
      for (let n = 2; existing.some(d => d.name === name); n++) name = `${base} (${n})`;
      task = await load(f);
      const pdf = await task.promise;
      await addDoc({ id: Date.now() + '-' + Math.random().toString(36).slice(2), name, size: f.size, pages: pdf.numPages, added: Date.now(), lastPage: 0 }, f);
    } catch (err) {
      failed.push(`${f.name} (${err?.name === 'QuotaExceededError' ? 'storage full' : err?.name === 'PasswordException' ? 'password protected' : 'could not be read'})`);
    }
    await task?.destroy();
  }
  say(failed.length ? 'Not imported: ' + failed.join(', ') : '');
  refresh();
};

let cur, task, pdf, page = 1, zoom = 1, job, seq = 0;

async function openDoc(d) {
  cur = d; zoom = 1; page = d.lastPage || 1;
  $('title').textContent = d.name;
  $('reader').hidden = false;
  history.pushState({ reader: 1 }, '');
  const mine = ++seq;
  $('pageno').textContent = 'Loading';
  try {
    const t = await load(await getFile(d.id));
    const p = await t.promise;
    if (mine !== seq) return t.destroy();
    task = t; pdf = p;
    d.opened = Date.now();
    await render();
  } catch {
    say('Could not open this file.');
    history.back();
  }
}

async function render() {
  const mine = ++seq;
  const p = await pdf.getPage(page);
  if (mine !== seq) return;
  job?.cancel();
  const fit = ($('stage').clientWidth - 16) / p.getViewport({ scale: 1 }).width;
  const view = p.getViewport({ scale: fit * zoom });
  // cap pixels so deep zoom does not crash the phone
  const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(8e6 / (view.width * view.height)));
  const c = $('canvas');
  c.width = view.width * dpr; c.height = view.height * dpr;
  c.style.width = view.width + 'px'; c.style.height = view.height + 'px';
  $('pageno').textContent = `${page} / ${pdf.numPages}`;
  job = p.render({ canvasContext: c.getContext('2d'), viewport: view, transform: [dpr, 0, 0, dpr, 0, 0] });
  try { await job.promise; } catch (e) { if (e.name !== 'RenderingCancelledException') throw e; return; }
  cur.lastPage = page;
  await putDoc(cur);
}

function go(n) {
  if (!pdf || !(n >= 1 && n <= pdf.numPages)) return;
  page = n; $('stage').scrollTo(0, 0); render();
}
$('prev').onclick = () => go(page - 1);
$('next').onclick = () => go(page + 1);
$('pageno').onclick = () => go(parseInt(prompt('Go to page')));
const setZoom = z => { if (pdf) { zoom = Math.min(4, Math.max(.5, z)); render(); } };
$('in').onclick = () => setZoom(zoom + .25);
$('out').onclick = () => setZoom(zoom - .25);
$('back').onclick = () => history.back();
onpopstate = () => {
  if ($('reader').hidden) return;
  seq++; job?.cancel(); task?.destroy(); task = pdf = null;
  $('canvas').width = 0;
  $('reader').hidden = true;
  refresh();
};

$('search').oninput = $('sort').onchange = refresh;
for (const b of $('nav').children) b.onclick = async () => {
  for (const x of $('nav').children) x.removeAttribute('aria-current');
  b.setAttribute('aria-current', 'page');
  $('library').hidden = b.dataset.view !== 'library';
  $('settings').hidden = b.dataset.view !== 'settings';
  const e = await navigator.storage?.estimate?.();
  if (e) $('usage').textContent = `Using ${mb(e.usage)} of about ${mb(e.quota)} available.`;
};
$('persist').onclick = async () => {
  const ok = await navigator.storage?.persist?.();
  $('persist').textContent = ok ? 'Storage is protected' : 'Chrome declined. Install the app, then try again.';
};

const theme = t => { document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch {} };
let saved; try { saved = localStorage.theme; } catch {}
theme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('theme').onclick = () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

navigator.serviceWorker?.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => say('Ready to work offline.'));
refresh();
