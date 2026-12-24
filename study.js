import { allStudies, putStudy, removeStudy } from './db.js';
const $ = id => document.getElementById(id);
const say = m => $('smsg').textContent = m;
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const PROMPT = `You are helping a medical student. Use ONLY the attached lecture. Return JSON:
{"title":string,"summary":[{"point":string,"page":number}],"mcqs":[{"q":string,"options":[4 strings],"answer":0-3,"why":string,"page":number}]}
"summary": the high-yield exam points. "mcqs": 15 questions, including clinical cases when the lecture supports them. "page" is the page position in the PDF file, starting at 1. Write in English.`;

let key = ''; try { key = localStorage.geminiKey || ''; } catch {}
$('key').value = key;
$('key').onchange = () => { key = $('key').value.trim(); try { localStorage.geminiKey = key; } catch {} };

const valid = s => s && typeof s.title === 'string' && Array.isArray(s.summary) && Array.isArray(s.mcqs) &&
  s.summary.every(p => p && typeof p.point === 'string') &&
  s.mcqs.every(m => m && typeof m.q === 'string' && Array.isArray(m.options) && m.options[m.answer] !== undefined);

async function save(s) {
  if (!valid(s)) throw new Error('This is not a valid study file.');
  // always a new id, so nothing is ever overwritten
  await putStudy({ title: s.title, summary: s.summary, mcqs: s.mcqs, id: Date.now() + '-' + Math.random().toString(36).slice(2) });
  await list();
}

const base64 = file => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = () => no(r.error);
  r.readAsDataURL(file);
});

async function generate(file) {
  const body = JSON.stringify({
    contents: [{ parts: [{ inlineData: { mimeType: 'application/pdf', data: await base64(file) } }, { text: PROMPT }] }],
    generationConfig: { responseMimeType: 'application/json' }
  });
  let error;
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const text = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      try { return JSON.parse(text); } catch { throw new Error('The answer was incomplete. Try a shorter PDF.'); }
    }
    error = new Error(`${r.status}: ${j.error?.message || 'request failed'}`);
    if (![404, 429, 500, 503].includes(r.status)) break;
  }
  throw error;
}

$('gen').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (!key) return say('Add your Gemini API key in Settings first.');
  if (!navigator.onLine) return say('You need internet to generate.');
  if (file.size > 30 * 1048576) return say('File is over 30 MB. Split it into lectures.');
  $('gen').disabled = true;
  say('Generating… this can take a few minutes. Keep the app open.');
  try { await save(await generate(file)); say('Saved. It now works offline.'); }
  catch (err) { say('Failed: ' + err.message); }
  $('gen').disabled = false;
};

$('imp').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try { await save(JSON.parse(await file.text())); say('Imported.'); }
  catch (err) { say('Import failed: ' + err.message); }
};

const el = (tag, text = '', ...kids) => {
  const e = document.createElement(tag);
  e.textContent = text; e.dir = 'auto'; e.append(...kids);
  return e;
};
const button = (text, onclick) => Object.assign(el('button', text), { onclick });

function question(m, i) {
  const result = el('p');
  return el('div', '', el('p', `${i + 1}. ${m.q}`), ...m.options.map((o, n) => {
    const b = button(o, () => {
      result.textContent = `${n === m.answer ? '✅ Correct.' : '❌ Answer: ' + m.options[m.answer]} ${m.why || ''} (p. ${m.page ?? '?'})`;
    });
    b.className = 'option';
    return b;
  }), result);
}

function show(s) {
  $('sview').replaceChildren(
    button('← All lectures', () => { $('sview').replaceChildren(); $('shome').hidden = false; }),
    el('h2', s.title),
    el('h3', 'High-yield'),
    el('ul', '', ...s.summary.map(p => el('li', `${p.point} (p. ${p.page ?? '?'})`))),
    el('h3', 'MCQs'),
    ...s.mcqs.map(question));
  $('shome').hidden = true;
  scrollTo(0, 0);
}

async function list() {
  const all = await allStudies();
  $('slist').replaceChildren(...all.reverse().map(s => el('li', '',
    button(s.title, () => show(s)),
    button('Export', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(s)], { type: 'application/json' }));
      a.download = s.title.replace(/[\\/:*?"<>|]/g, '') + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }),
    button('Delete', async () => { if (confirm(`Delete “${s.title}”?`)) { await removeStudy(s.id); list(); } }))));
}
list();
