/* The PDFs under review, kept on this computer by the window itself. */

const databaseName = "latexdo-reviews";
const storeName = "pdfs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("No storage."));
  });
}

async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = work(transaction.objectStore(storeName));
      // Written only once the transaction is through, not when it was asked for.
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error ?? new Error("The PDF could not be stored."));
    });
  } finally {
    database.close();
  }
}

export const keepPdf = (id: string, data: Uint8Array) =>
  inStore("readwrite", (store) => store.put(data, id));

export async function readKeptPdf(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const data: unknown = await inStore("readonly", (store) => store.get(id));
  return data instanceof Uint8Array ? new Uint8Array(data) : null;
}

export const dropPdf = (id: string) =>
  inStore("readwrite", (store) => store.delete(id));
