// Data layer. Future versions must only ADD stores/fields, never delete them.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('studyvault', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('docs', { keyPath: 'id' });
    r.result.createObjectStore('files');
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
