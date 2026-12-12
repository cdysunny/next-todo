let connection;
function open() {
  return connection ??= new Promise((resolve,reject) => {
    const req = indexedDB.open('next-todo-v2',1);
    req.onupgradeneeded = () => req.result.createObjectStore('accounts');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { connection = null; reject(req.error); };
  });
}

// The synchronous reducer runs inside one IndexedDB transaction across tabs.
export async function cache(key, change) {
  const db = await open();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('accounts',change ? 'readwrite' : 'readonly');
    const store = tx.objectStore('accounts'), request = store.get(key);
    let value;
    request.onsuccess = () => {
      try {
        value = request.result;
        if (change) {
          value = change(value);
          if (value === undefined) store.delete(key);
          else store.put(value,key);
        }
      } catch (error) { tx.abort(); reject(error); }
    };
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error);
  });
}
