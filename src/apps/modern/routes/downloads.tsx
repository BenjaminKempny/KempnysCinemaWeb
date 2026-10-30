import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { useApi } from 'hooks/useApi';
import globalize from 'lib/globalize';
import { playbackManager } from 'components/playback/playbackmanager';
import { deleteLocalFile, downloadProgress, downloadProgressEvents, ensurePermission, openLocalFile } from 'scripts/downloadFolder';
import { download } from 'scripts/fileDownloader';
import { type DownloadRecord, downloadHistoryEvents, getDownloads, removeDownload } from 'scripts/downloadHistory';
import Events from 'utils/events';

import { FolderPanel, useFolderName } from '../features/home/DownloadFolderPanel';
import CinemaPage from '../features/home/CinemaPage';

function useDownloads() {
    const [ downloads, setDownloads ] = useState(getDownloads);
    useEffect(() => {
        const refresh = () => setDownloads(getDownloads());
        Events.on(downloadHistoryEvents, 'change', refresh);
        return () => Events.off(downloadHistoryEvents, 'change', refresh);
    }, []);
    return downloads;
}

function useProgress(itemId: string) {
    const [ progress, setProgress ] = useState(downloadProgress.get(itemId));
    useEffect(() => {
        const refresh = () => setProgress(downloadProgress.get(itemId));
        Events.on(downloadProgressEvents, 'change', refresh);
        refresh();
        return () => Events.off(downloadProgressEvents, 'change', refresh);
    }, [itemId]);
    return progress;
}

function LocalPlayer({ src, title, onClose }: Readonly<{ src: string; title: string; onClose: () => void }>) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    return <div className='cinemaLocalPlayer' role='dialog' aria-label={title}>
        <button type='button' className='cinemaButton' onClick={onClose}>{globalize.translate('Close')}</button>
        <video src={src} controls autoPlay><track kind='captions' /></video>
    </div>;
}

function DownloadCard({ record, folderName, onPlayLocal }: Readonly<{
    record: DownloadRecord;
    folderName?: string;
    onPlayLocal: (record: DownloadRecord) => void;
}>) {
    const { api, __legacyApiClient__: client } = useApi();
    const image = record.imageTag ?
        client?.getImageUrl(record.itemId, { type: 'Primary', tag: record.imageTag, maxWidth: 400, quality: 90 }) :
        undefined;
    const detailsUrl = `/details?${new URLSearchParams({ id: record.itemId, serverId: record.serverId }).toString()}`;
    const title = record.seriesName || record.name;
    const subtitle = record.seriesName ? record.name : record.year?.toString();

    const onDownload = useCallback(() => {
        if (!api) return;
        const url = getLibraryApi(api).getDownloadUrl({ itemId: record.itemId });
        download([{ url, itemId: record.itemId, serverId: record.serverId, title: record.name }]);
    }, [api, record]);
    const progress = useProgress(record.itemId);
    const percent = progress?.total ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : undefined;
    const isLocal = !!record.localFile && !!folderName && !progress;
    const onPlay = useCallback(() => {
        if (isLocal) {
            onPlayLocal(record);
            return;
        }
        playbackManager.play({ ids: [ record.itemId ], serverId: record.serverId }).catch(err => console.warn(err));
    }, [record, isLocal, onPlayLocal]);
    const onRemove = useCallback(() => {
        if (record.localFile && folderName) deleteLocalFile(record.localFile).catch(err => console.warn(err));
        removeDownload(record.itemId, record.serverId);
    }, [record, folderName]);

    return <article className='cinemaCard cinemaDownload'>
        <Link to={detailsUrl} className='cinemaCardLink'>
            {image ?
                <img className='cinemaCardImage' src={image} alt='' loading='lazy' /> :
                <span className='cinemaCardImage cinemaCard-placeholder'><MovieOutlined aria-hidden='true' /></span>}
            <div className='cinemaCardBody'>
                <h3>{title}</h3>
                {subtitle && <p>{subtitle}</p>}
                {isLocal && <span className='cinemaLocalBadge'>{globalize.translate('CinemaSavedLocally')}</span>}
            </div>
        </Link>
        {progress && <div className='cinemaDownloadProgress'>
            <progress value={percent} max={percent === undefined ? undefined : 100} />
            <span>{percent === undefined ? globalize.translate('CinemaDownloading') : `${percent}%`}</span>
        </div>}
        <div className='cinemaDownloadActions'>
            <button type='button' className='cinemaButton cinemaButton-primary' onClick={onPlay}>
                <PlayArrowRounded />{globalize.translate('Play')}
            </button>
            <button type='button' className='cinemaButton' onClick={onDownload} disabled={!api}>
                <DownloadRounded />{globalize.translate('Download')}
            </button>
            <button type='button' className='cinemaButton' onClick={onRemove}>{globalize.translate('ButtonRemove')}</button>
        </div>
    </article>;
}

function groupDownloads(downloads: DownloadRecord[]) {
    const movies: DownloadRecord[] = [];
    const bySeries = new Map<string, DownloadRecord[]>();
    for (const record of downloads) {
        if (record.seriesName) {
            bySeries.set(record.seriesName, [ ...(bySeries.get(record.seriesName) || []), record ]);
        } else {
            movies.push(record);
        }
    }
    const series = [ ...bySeries.entries() ].sort(([ a ], [ b ]) => a.localeCompare(b)).map(([ name, records ]) => {
        const seasons = new Map<number | undefined, DownloadRecord[]>();
        for (const record of records) {
            seasons.set(record.seasonNumber, [ ...(seasons.get(record.seasonNumber) || []), record ]);
        }
        return {
            name,
            seasons: [ ...seasons.entries() ]
                .sort(([ a ], [ b ]) => (a ?? Infinity) - (b ?? Infinity))
                .map(([ number, items ]) => ({
                    number,
                    records: [ ...items ].sort((a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0) || a.name.localeCompare(b.name))
                }))
        };
    });
    return { movies, series };
}

export default function Downloads() {
    const downloads = useDownloads();
    const folderName = useFolderName();
    const [ local, setLocal ] = useState<{ src: string; title: string }>();

    const playLocal = useCallback((record: DownloadRecord) => {
        const streamFromServer = () => {
            playbackManager.play({ ids: [ record.itemId ], serverId: record.serverId }).catch(err => console.warn(err));
        };
        if (!record.localFile) {
            streamFromServer();
            return;
        }
        ensurePermission('read')
            .then(granted => granted ? openLocalFile(record.localFile!) : Promise.reject(new Error('no access')))
            .then(file => setLocal({ src: URL.createObjectURL(file), title: record.name }))
            .catch(streamFromServer);
    }, []);
    const closeLocal = useCallback(() => {
        setLocal(current => {
            if (current) URL.revokeObjectURL(current.src);
            return undefined;
        });
    }, []);

    const groups = useMemo(() => groupDownloads(downloads), [downloads]);
    const renderCard = (record: DownloadRecord) => <DownloadCard key={`${record.serverId}:${record.itemId}`} record={record} folderName={folderName} onPlayLocal={playLocal} />;

    return <CinemaPage title={globalize.translate('DownloadManager')} active='downloads'>
        {!folderName && <FolderPanel folderName={folderName} />}
        {local && <LocalPlayer src={local.src} title={local.title} onClose={closeLocal} />}
        {downloads.length ? (
            <>
                {groups.movies.length > 0 && <section className='cinemaSection'>
                    <header className='cinemaSectionHeader'><h2>{globalize.translate('Movies')}</h2></header>
                    <div className='cinemaGrid'>{groups.movies.map(renderCard)}</div>
                </section>}
                {groups.series.map(group => <section className='cinemaSection' key={group.name}>
                    <header className='cinemaSectionHeader'><h2>{group.name}</h2></header>
                    {group.seasons.map(season => <div className='cinemaDownloadSeason' key={season.number ?? 'other'}>
                        <h3 className='cinemaDownloadSeasonTitle'>{season.number === undefined ? globalize.translate('Episodes') : `${globalize.translate('Season')} ${season.number}`}</h3>
                        <div className='cinemaGrid'>{season.records.map(renderCard)}</div>
                    </div>)}
                </section>)}
            </>
        ) : (
            <div className='cinemaEmpty'>
                <DownloadRounded aria-hidden='true' />
                <h2>{globalize.translate('CinemaNoDownloads')}</h2>
                <p>{globalize.translate('CinemaNoDownloadsHelp')}</p>
            </div>
        )}
    </CinemaPage>;
}
