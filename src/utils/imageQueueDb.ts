import type { ComicType, OcrBubbleBlock, QueueImageItem, QueueItemStatus } from '../types/miluna';

const DB_NAME = 'miluna_ocr_db';
const DB_VERSION = 1;
const STORE_IMAGES = 'queue_images';
const STORE_META = 'session_meta';
const ACTIVE_ID_KEY = 'active_image_id';

export interface StoredQueueRecord {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  lastModified: number;
  fingerprint: string;
  order: number;
  width?: number;
  height?: number;
  comicType: ComicType;
  status: QueueItemStatus;
  errorMessage?: string;
  blocks: OcrBubbleBlock[];
  editorDraft?: string;
  blob: Blob;
  thumbnailBlob: Blob;
}

function openMilunaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_IMAGES)) {
        const store = db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
        store.createIndex('order', 'order', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Gagal membuka penyimpanan antrean gambar.'));
  });
}

function recordToQueueItem(record: StoredQueueRecord): QueueImageItem {
  const thumbSource = record.thumbnailBlob ?? record.blob;
  return {
    id: record.id,
    fileName: record.fileName,
    fileSize: record.fileSize,
    mimeType: record.mimeType,
    lastModified: record.lastModified,
    fingerprint: record.fingerprint,
    order: record.order,
    width: record.width,
    height: record.height,
    thumbnailUrl: URL.createObjectURL(thumbSource),
    comicType: record.comicType,
    status: record.status,
    errorMessage: record.errorMessage,
    blocks: record.blocks ?? [],
    ...(typeof record.editorDraft === 'string' ? { editorDraft: record.editorDraft } : {}),
  };
}

export async function loadQueueSession(): Promise<{
  items: QueueImageItem[];
  activeImageId: string | null;
}> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_IMAGES, STORE_META], 'readonly');
    const imageStore = tx.objectStore(STORE_IMAGES);
    const metaStore = tx.objectStore(STORE_META);

    const recordsReq = imageStore.getAll();
    const activeReq = metaStore.get(ACTIVE_ID_KEY);

    let records: StoredQueueRecord[] = [];
    let activeImageId: string | null = null;

    recordsReq.onsuccess = () => {
      records = (recordsReq.result as StoredQueueRecord[]) ?? [];
    };

    activeReq.onsuccess = () => {
      const meta = activeReq.result as { key: string; value: string | null } | undefined;
      activeImageId = meta?.value ?? null;
    };

    tx.oncomplete = () => {
      db.close();
      records.sort((a, b) => a.order - b.order);
      const items = records.map(recordToQueueItem);
      resolve({ items, activeImageId });
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal memuat antrean gambar dari IndexedDB.'));
    };
  });
}

export async function saveQueueRecords(records: StoredQueueRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    const store = tx.objectStore(STORE_IMAGES);
    for (const record of records) {
      store.put(record);
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal menyimpan gambar ke IndexedDB.'));
    };
  });
}

export async function deleteQueueRecord(id: string): Promise<void> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    tx.objectStore(STORE_IMAGES).delete(id);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal menghapus gambar dari IndexedDB.'));
    };
  });
}

export async function clearAllQueueRecords(): Promise<void> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_IMAGES, STORE_META], 'readwrite');
    tx.objectStore(STORE_IMAGES).clear();
    tx.objectStore(STORE_META).put({ key: ACTIVE_ID_KEY, value: null });

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal mengosongkan antrean gambar.'));
    };
  });
}

export async function saveActiveImageId(activeImageId: string | null): Promise<void> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: ACTIVE_ID_KEY, value: activeImageId });

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal menyimpan gambar aktif.'));
    };
  });
}

export async function loadFullImageBlob(id: string): Promise<Blob | null> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readonly');
    const req = tx.objectStore(STORE_IMAGES).get(id);

    let resultBlob: Blob | null = null;
    req.onsuccess = () => {
      const record = req.result as StoredQueueRecord | undefined;
      resultBlob = record?.blob ?? null;
    };

    tx.oncomplete = () => {
      db.close();
      resolve(resultBlob);
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal membaca gambar asli dari IndexedDB.'));
    };
  });
}

export async function updateQueueRecordOcrState(
  id: string,
  patch: {
    status: QueueItemStatus;
    comicType?: ComicType;
    errorMessage?: string;
    blocks?: OcrBubbleBlock[];
    editorDraft?: string;
  }
): Promise<void> {
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    const store = tx.objectStore(STORE_IMAGES);
    const getReq = store.get(id);

    getReq.onsuccess = () => {
      const existing = getReq.result as StoredQueueRecord | undefined;
      if (!existing) return;
      const updated: StoredQueueRecord = {
        ...existing,
        status: patch.status,
        comicType: patch.comicType ?? existing.comicType,
        errorMessage: patch.errorMessage,
        blocks: patch.blocks ?? existing.blocks,
        editorDraft:
          patch.editorDraft !== undefined ? patch.editorDraft : existing.editorDraft,
      };
      store.put(updated);
    };

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal menyimpan hasil OCR ke IndexedDB.'));
    };
  });
}

export async function updateQueueOrders(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const db = await openMilunaDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    const store = tx.objectStore(STORE_IMAGES);

    orderedIds.forEach((id, index) => {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredQueueRecord | undefined;
        if (!existing) return;
        store.put({
          ...existing,
          order: index + 1,
        });
      };
    });

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Gagal memperbarui urutan antrean di IndexedDB.'));
    };
  });
}

