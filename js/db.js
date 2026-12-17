// Almacenamiento local en IndexedDB: documentos del espacio de trabajo y valores sueltos.
const DB_NAME = 'multipad';
const DB_VERSION = 2;
let dbPromise = null;

const STORES = { docs: { keyPath: 'id' }, kv: undefined, assets: { keyPath: 'id' } };

// version sin valor = abrir la base con la versión que ya tenga en este navegador.
function openAt(version) {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    req.onupgradeneeded = () => {
      for (const [name, opts] of Object.entries(STORES)) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, opts);
      }
    };
    req.onsuccess = () => {
      // Si otra ventana abre una versión nueva de la base, esta cede la conexión.
      req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

// Otra compilación de Multipad en la misma dirección pudo dejar la base en una versión mayor.
// En ese caso se usa tal como está, sin borrar nada, y solo se crean los almacenes que falten.
async function openAny() {
  try {
    return await openAt(DB_VERSION);
  } catch (err) {
    if (err?.name !== 'VersionError') throw err;
  }
  const db = await openAt();
  if (Object.keys(STORES).every((name) => db.objectStoreNames.contains(name))) return db;
  const next = db.version + 1;
  db.close();
  return openAt(next);
}

function openDB() {
  if (!dbPromise) dbPromise = openAny().catch((err) => { dbPromise = null; throw err; });
  return dbPromise;
}

// Un documento guardado por otra versión puede no traer texto.
const withText = (doc) => (doc && typeof doc.content !== 'string' ? { ...doc, content: '' } : doc);

async function run(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const db = {
  getDoc: async (id) => withText(await run('docs', 'readonly', (s) => s.get(id))),
  allDocs: async () => (await run('docs', 'readonly', (s) => s.getAll())).map(withText),
  deleteDoc: (id) => run('docs', 'readwrite', (s) => { s.delete(id); }),
  async putDoc(doc) {
    try {
      await run('docs', 'readwrite', (s) => { s.put(doc); });
    } catch (err) {
      // Algunos navegadores no pueden guardar el "handle" del archivo; se guarda sin él.
      if (doc.handle) {
        const { handle, ...rest } = doc;
        await run('docs', 'readwrite', (s) => { s.put(rest); });
      } else {
        throw err;
      }
    }
  },
  // Imágenes, audio y video: {id, name, type, blob, size, updated, folder, given}. given = lo incluyó el docente.
  getAsset: (id) => run('assets', 'readonly', (s) => s.get(id)),
  allAssets: () => run('assets', 'readonly', (s) => s.getAll()),
  putAsset: (asset) => run('assets', 'readwrite', (s) => { s.put(asset); }),
  deleteAsset: (id) => run('assets', 'readwrite', (s) => { s.delete(id); }),
  deleteKey: (key) => run('kv', 'readwrite', (s) => { s.delete(key); }),
  clearDocs: () => run('docs', 'readwrite', (s) => { s.clear(); }),
  clearAssets: () => run('assets', 'readwrite', (s) => { s.clear(); }),
  get: (key) => run('kv', 'readonly', (s) => s.get(key)),
  set: (key, value) => run('kv', 'readwrite', (s) => { s.put(value, key); }),
};
