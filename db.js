// Data layer. Future versions must only ADD stores/fields, never delete them.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('studyvault', 2);
  r.onupgradeneeded = () => {
    const has = n => r.result.objectStoreNames.contains(n);
    if (!has('docs')) r.result.createObjectStore('docs', { keyPath: 'id' });
    if (!has('files')) r.result.createObjectStore('files');
    if (!has('studies')) r.result.createObjectStore('studies', { keyPath: 'id' });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx(stores, mode, fn) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode);
    const r = fn(t);
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const allDocs = () => tx('docs', 'readonly', t => t.objectStore('docs').getAll());
export const putDoc = d => tx('docs', 'readwrite', t => t.objectStore('docs').put(d));
export const getFile = id => tx('files', 'readonly', t => t.objectStore('files').get(id));
export const addDoc = (d, file) => tx(['docs', 'files'], 'readwrite', t => {
  t.objectStore('docs').add(d);
  t.objectStore('files').add(file, d.id);
});
export const removeDoc = id => tx(['docs', 'files'], 'readwrite', t => {
  t.objectStore('docs').delete(id);
  t.objectStore('files').delete(id);
});
export const allStudies = () => tx('studies', 'readonly', t => t.objectStore('studies').getAll());
export const putStudy = s => tx('studies', 'readwrite', t => t.objectStore('studies').put(s));
export const removeStudy = id => tx('studies', 'readwrite', t => t.objectStore('studies').delete(id));
