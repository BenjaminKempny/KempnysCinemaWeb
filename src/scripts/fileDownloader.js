import { recordDownload, setLocalFile } from './downloadHistory';
import { ensurePermission, fileNameFor, hasFolder, saveToFolder } from './downloadFolder';
import multiDownload from './multiDownload';
import shell from './shell';
import toast from 'components/toast/toast';
import globalize from 'lib/globalize';

function browserDownload(items) {
    if (!shell.downloadFiles(items)) {
        multiDownload(items.map(function (item) {
            return item.url;
        }));
    }
}

async function downloadToFolder(items) {
    for (const entry of items) {
        const item = entry.item;
        try {
            const name = fileNameFor(item.Name || '', item.Path, item.Container);
            await saveToFolder(entry.url, name, item.Id);
            setLocalFile(item.Id, item.ServerId || entry.serverId, name);
        } catch (err) {
            console.warn('[fileDownloader] saving to folder failed, using browser download', err);
            toast(globalize.translate('CinemaDownloadFailed', item.Name || '', err?.message || String(err)));
            browserDownload([ entry ]);
        }
    }
}

export function download(items) {
    items.forEach(entry => {
        if (entry.item) recordDownload(entry.item, entry.serverId);
    });

    if (hasFolder() && items.every(entry => entry.item)) {
        ensurePermission('readwrite').then(granted => {
            if (granted) return downloadToFolder(items);
            toast(globalize.translate('CinemaDownloadNoPermission'));
            return browserDownload(items);
        }).catch(err => {
            console.warn('[fileDownloader] download failed', err);
            toast(globalize.translate('CinemaDownloadFailed', '', err?.message || String(err)));
        });
        return;
    }

    browserDownload(items);
}
