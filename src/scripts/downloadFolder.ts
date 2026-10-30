import Events from 'utils/events';

const DB_NAME = 'kempnyCinemaDownloads';
const STORE = 'handles';
const KEY = 'folder';

type FolderHandle = FileSystemDirectoryHandle & {
    queryPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
};

type PickerWindow = Window & { showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle> };

/** Fires when the selected download folder changes. */
export const downloadFolderEvents = {};

let folder: FolderHandle | undefined;

export const isFolderSupported = () => typeof (window as PickerWindow).showDirectoryPicker === 'function';

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function dbRun<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const req = op(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

const loaded = isFolderSupported() ?
    dbRun<FolderHandle | undefined>('readonly', s => s.get(KEY))
        .then(h => {
            folder = h;
            Events.trigger(downloadFolderEvents, 'change');
        })
        .catch(() => undefined) :
    Promise.resolve();

export const whenFolderLoaded = () => loaded;
export const getFolderName = () => folder?.name;
export const hasFolder = () => !!folder;

export async function chooseFolder(): Promise<boolean> {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) return false;
    try {
        folder = await picker.call(window, { id: 'kempnyCinema', mode: 'readwrite' }) as FolderHandle;
    } catch {
        return false;
    }
    await dbRun('readwrite', s => s.put(folder, KEY));
    Events.trigger(downloadFolderEvents, 'change');
    return true;
}

export async function forgetFolder() {
    folder = undefined;
    await dbRun('readwrite', s => s.delete(KEY));
    Events.trigger(downloadFolderEvents, 'change');
}

/** Must be called synchronously from a user gesture. */
export function ensurePermission(mode: 'read' | 'readwrite'): Promise<boolean> {
    const handle = folder;
    if (!handle?.requestPermission) return Promise.resolve(!!handle);
    return handle.requestPermission({ mode }).then(state => state === 'granted', () => false);
}

export function fileNameFor(name: string, path?: string | null, container?: string | null) {
    const fromPath = path?.split(/[\\/]/).pop();
    const extension = container ? `.${container.split(',')[0]}` : '';
    const base = (fromPath || name + extension).replace(/[\\/:*?"<>|]/g, '_');
    return base || 'download';
}

export interface DownloadProgress {
    loaded: number;
    total: number;
}

/** Progress of running folder downloads, keyed by item id. */
export const downloadProgress = new Map<string, DownloadProgress>();
export const downloadProgressEvents = {};

function setProgress(key: string, value?: DownloadProgress) {
    if (value) downloadProgress.set(key, value);
    else downloadProgress.delete(key);
    Events.trigger(downloadProgressEvents, 'change');
}

export async function saveToFolder(url: string, fileName: string, key: string): Promise<string> {
    if (!folder) throw new Error('No download folder selected');
    const dir = folder;
    try {
        const response = await fetch(url);
        if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
        const total = Number(response.headers.get('content-length')) || 0;
        let received = 0;
        let lastUpdate = 0;
        setProgress(key, { loaded: received, total });
        // eslint-disable-next-line compat/compat
        const counter = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                received += chunk.byteLength;
                const now = Date.now();
                if (now - lastUpdate > 250) {
                    lastUpdate = now;
                    setProgress(key, { loaded: received, total });
                }
                controller.enqueue(chunk);
            }
        });
        const handle = await dir.getFileHandle(fileName, { create: true });
        const writable = await handle.createWritable();
        await response.body.pipeThrough(counter).pipeTo(writable);
        return fileName;
    } finally {
        setProgress(key);
    }
}

export async function openLocalFile(fileName: string): Promise<File> {
    if (!folder) throw new Error('No download folder selected');
    const handle = await folder.getFileHandle(fileName);
    return handle.getFile();
}

export async function deleteLocalFile(fileName: string) {
    try {
        await folder?.removeEntry(fileName);
    } catch {
        // file already gone
    }
}
