import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import Events from 'utils/events';

const STORAGE_KEY = 'kempnyCinemaDownloads';
const MAX_ENTRIES = 200;

export interface DownloadRecord {
    itemId: string;
    serverId: string;
    name: string;
    seriesName?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    type?: string;
    year?: number;
    imageTag?: string;
    downloadedAt: number;
    localFile?: string;
}

/** Notifies listeners whenever the list of recorded downloads changes. */
export const downloadHistoryEvents = {};

function read(): DownloadRecord[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        return Array.isArray(parsed) ? parsed as DownloadRecord[] : [];
    } catch {
        return [];
    }
}

function write(records: DownloadRecord[]) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_ENTRIES)));
    } catch (err) {
        console.warn('[downloadHistory] unable to persist downloads', err);
    }
    Events.trigger(downloadHistoryEvents, 'change');
}

export function getDownloads(): DownloadRecord[] {
    return read().sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export function recordDownload(item: BaseItemDto, serverId?: string) {
    const id = item.Id;
    const server = item.ServerId || serverId;
    if (!id || !server) return;

    const record: DownloadRecord = {
        itemId: id,
        serverId: server,
        name: item.Name || '',
        seriesName: item.SeriesName || undefined,
        seasonNumber: item.ParentIndexNumber ?? undefined,
        episodeNumber: item.IndexNumber ?? undefined,
        type: item.Type,
        year: item.ProductionYear || undefined,
        imageTag: item.ImageTags?.Primary || undefined,
        downloadedAt: Date.now()
    };
    write([ record, ...read().filter(r => !(r.itemId === id && r.serverId === server)) ]);
}

export function setLocalFile(itemId: string, serverId: string, localFile: string) {
    write(read().map(r => r.itemId === itemId && r.serverId === serverId ? { ...r, localFile } : r));
}

export function removeDownload(itemId: string, serverId: string) {
    write(read().filter(r => !(r.itemId === itemId && r.serverId === serverId)));
}

export function clearDownloads() {
    write([]);
}
