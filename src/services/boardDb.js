const DB_NAME = 'taskflow-board-v12';

let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);

      request.onupgradeneeded = () => {
        const db = request.result;

        db.createObjectStore('snapshots', {
          keyPath: 'owner'
        });

        const outbox = db.createObjectStore('outbox', {
          keyPath: ['owner', 'taskId']
        });

        outbox.createIndex('owner', 'owner');
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return dbPromise;
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function readBoard(owner) {
  const db = await openDb();

  const tx = db.transaction(
    ['snapshots', 'outbox'],
    'readonly'
  );

  const snapshot = result(
    tx.objectStore('snapshots').get(owner)
  );

  const pending = result(
    tx.objectStore('outbox')
      .index('owner').getAll(owner)
  );

  const [saved, edits] = await Promise.all([
    snapshot,
    pending
  ]);

  return {
    cards: saved?.cards ?? [],
    pending: edits
  };
}

export async function enqueue(owner, card, status) {
  const db = await openDb();

  const tx = db.transaction('outbox', 'readwrite');
  const done = completed(tx);

  tx.objectStore('outbox').add({
    owner,
    taskId: card.id,
    title: card.title,
    status,
    version: card.status_version,
    operationId: crypto.randomUUID(),
    issue: null
  });

  await done;
}

export async function settle(owner, decisions, cards) {
  const db = await openDb();

  const tx = db.transaction(
    ['snapshots', 'outbox'],
    'readwrite'
  );

  const done = completed(tx);
  const snapshots = tx.objectStore('snapshots');
  const outbox = tx.objectStore('outbox');

  snapshots.put({ owner, cards });

  for (const decision of decisions) {
    const edit = decision.edit;
    const key = [owner, edit.taskId];

    const request = outbox.get(key);

    request.onsuccess = () => {
      const current = request.result;

      if (
        !current ||
        current.operationId !== edit.operationId
      ) {
        return;
      }

      if (decision.issue) {
        outbox.put({
          ...current,
          issue: decision.issue
        });
      } else {
        outbox.delete(key);
      }
    };
  }

  await done;
}

export async function discard(owner, taskId) {
  const db = await openDb();

  const tx = db.transaction('outbox', 'readwrite');
  const done = completed(tx);

  tx.objectStore('outbox').delete([owner, taskId]);

  await done;
}