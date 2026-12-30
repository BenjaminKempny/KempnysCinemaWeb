import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import { ItemSortBy } from '@jellyfin/sdk/lib/generated-client/models/item-sort-by';
import { SortOrder } from '@jellyfin/sdk/lib/generated-client/models/sort-order';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import React, { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import globalize from 'lib/globalize';

import {
    type CinemaScope,
    useCinemaCollectionMutations,
    useCinemaCollections,
    useCinemaContinue,
    useCinemaHero,
    useCinemaItems
} from './api';
import type { CollectionEditorOptions } from './CollectionManager';
import Dialog from './CinemaDialog';
import InfiniteScroll from './InfiniteScroll';
import MediaCard, { Artwork, RequestState, useArtwork, useCinemaPlayback, useDetailsUrl } from './MediaCard';
import { cinemaUrl } from './navigation';
import { useCollectionOperationsDisabled } from './settings';

type ManageCollection = (options: CollectionEditorOptions) => void;

function heroMeta(item: BaseItemDto) {
    const meta: string[] = [];
    if (item.ProductionYear) meta.push(String(item.ProductionYear));
    const minutes = item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600_000_000) : 0;
    if (minutes) {
        meta.push(minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`);
        const end = new Date(Date.now() + minutes * 60_000);
        meta.push(end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }
    if (item.CommunityRating) meta.splice(minutes ? 2 : 1, 0, `\u2605 ${item.CommunityRating.toFixed(1)}`);
    if (item.OfficialRating) meta.push(item.OfficialRating);
    return meta;
}

function HeroContent({ item, previous, next }: Readonly<{ item: BaseItemDto; previous?: () => void; next?: () => void }>) {
    const play = useCinemaPlayback(item);
    const { mutate } = play;
    const onPlay = useCallback(() => mutate(), [mutate]);
    const to = useDetailsUrl(item);
    const artwork = useArtwork(item, true, 1600);
    return (
        <>
            {artwork && <img className='cinemaAmbient' src={artwork} alt='' />}
            <section className='cinemaHero' data-focus-region='spotlight' aria-label={globalize.translate('CinemaSpotlight')}>
                <Artwork item={item} wide eager className='cinemaHeroImage' />
                <div className='cinemaHeroContent'>
                    <p className='cinemaEyebrow'>{globalize.translate('CinemaSpotlight')}</p>
                    <div className='cinemaHeroTags'>
                        {item.Genres?.slice(0, 3).map(genre => <span key={genre} className='cinemaTag'>{genre}</span>)}
                    </div>
                    <h2>{item.Name}</h2>
                    <p className='cinemaHeroMeta'>{heroMeta(item).join(' · ')}</p>
                    <div className='cinemaHeroActions'>
                        <button className='cinemaButton cinemaButton-primary' disabled={play.isPending || !item.Id} onClick={onPlay}>
                            <PlayArrowRounded />{globalize.translate(item.UserData?.PlaybackPositionTicks ? 'ButtonResume' : 'Play')}
                        </button>
                        <Link to={to} className='cinemaButton'><InfoOutlined />{globalize.translate('CinemaDetails')}</Link>
                        {next && <>
                            <button className='cinemaIconButton' onClick={previous} aria-label={globalize.translate('CinemaPreviousTitle')}><ArrowBackRounded /></button>
                            <button className='cinemaIconButton' onClick={next} aria-label={globalize.translate('CinemaNextTitle')}><ArrowForwardRounded /></button>
                        </>}
                    </div>
                    {play.isError && <p role='alert'>{globalize.translate('CinemaPlaybackError')}</p>}
                </div>
            </section>
        </>
    );
}

export function Spotlight({ scope }: Readonly<{ scope: CinemaScope }>) {
    const query = useCinemaHero(scope);
    const { refetch } = query;
    const retry = useCallback(() => {
        void refetch();
    }, [refetch]);
    const [ index, setIndex ] = useState(0);
    const items = query.data || [];
    const item = items[index % items.length];
    const count = items.length;
    const previous = useCallback(() => setIndex(value => (value + count - 1) % count), [count]);
    const next = useCallback(() => setIndex(value => (value + 1) % count), [count]);
    if (!item) {
        return <RequestState pending={query.isLoading} error={query.isError} retry={retry} />;
    }
    return <HeroContent item={item}
        previous={count > 1 ? previous : undefined}
        next={count > 1 ? next : undefined} />;
}

export function ContinueWatching({ scope }: Readonly<{ scope: CinemaScope }>) {
    const query = useCinemaContinue(scope);
    const { refetch } = query;
    const retry = useCallback(() => {
        void refetch();
    }, [refetch]);
    if (!query.isLoading && !query.isError && !query.data?.length) {
        return null;
    }
    return (
        <section className='cinemaSection' data-focus-region='continue' aria-labelledby='cinemaContinueTitle'>
            <div className='cinemaSectionHeader'><h2 id='cinemaContinueTitle'>{globalize.translate('HeaderContinueWatching')}</h2></div>
            <RequestState pending={query.isLoading} error={query.isError} retry={retry} />
            <div className='cinemaRow focuscontainer-right'>
                {query.data?.map(item => <MediaCard key={item.Id} item={item} wide playOnSelect />)}
            </div>
        </section>
    );
}

export function Catalog({ scope, collectionId, title, onManage, onRemove }: Readonly<{
    scope: CinemaScope;
    collectionId?: string;
    title: string;
    onManage?: ManageCollection;
    onRemove?: (item: BaseItemDto) => void;
}>) {
    const itemsRef = useRef<HTMLDivElement>(null);
    const [ sort, setSort ] = useState('name');
    const sortBy = { name: ItemSortBy.SortName, added: ItemSortBy.DateCreated, year: ItemSortBy.PremiereDate }[sort] || ItemSortBy.SortName;
    const query = useCinemaItems(scope, {
        parentId: collectionId || scope.libraryId,
        sortBy: sort === 'name' ? [ItemSortBy.SortName] : [sortBy, ItemSortBy.SortName],
        sortOrder: [sort === 'name' ? SortOrder.Ascending : SortOrder.Descending]
    });
    const items = query.data?.pages.flatMap(page => page.Items || []) || [];
    const { refetch, fetchNextPage, isFetchNextPageError } = query;
    const retry = useCallback(() => {
        void (isFetchNextPageError ? fetchNextPage() : refetch());
    }, [fetchNextPage, isFetchNextPageError, refetch]);
    const onSortChange = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => setSort(event.target.value), []);
    const onAdd = useCallback((item: BaseItemDto) => onManage?.({ item }), [onManage]);
    return (
        <section className='cinemaCatalog' data-focus-region='catalog'>
            <div className='cinemaToolbar'>
                <h2>{title}</h2>
                <label className='cinemaSort'>{globalize.translate('LabelSortBy')}
                    <select className='cinemaSelect' value={sort} onChange={onSortChange}>
                        <option value='name'>{globalize.translate('Name')}</option>
                        <option value='added'>{globalize.translate('OptionDateAdded')}</option>
                        <option value='year'>{globalize.translate('OptionReleaseDate')}</option>
                    </select>
                </label>
            </div>
            <RequestState pending={query.isLoading} error={query.isError} retry={retry}
                empty={query.isSuccess && !items.length && !query.hasNextPage} />
            <div ref={itemsRef} className='cinemaGrid'>
                {items.map(item => <MediaCard key={item.Id} item={item}
                    onAdd={onManage ? onAdd : undefined} onRemove={onRemove} />)}
            </div>
            <InfiniteScroll query={query} queryKey={JSON.stringify([scope, collectionId, sort])} itemsRef={itemsRef} />
        </section>
    );
}

export function Collections({ scope, onManage }: Readonly<{ scope: CinemaScope; onManage?: ManageCollection }>) {
    const itemsRef = useRef<HTMLDivElement>(null);
    const query = useCinemaCollections(scope);
    const items = query.data?.pages.flatMap(page => page.Items || []) || [];
    const { refetch, fetchNextPage, isFetchNextPageError } = query;
    const retry = useCallback(() => {
        void (isFetchNextPageError ? fetchNextPage() : refetch());
    }, [fetchNextPage, isFetchNextPageError, refetch]);
    const onCreate = useCallback(() => onManage?.({}), [onManage]);
    return (
        <>
            <div className='cinemaToolbar'>
                <p>{globalize.translate('CinemaCollectionsIntro')}</p>
                {onManage && <button className='cinemaButton' onClick={onCreate}>{globalize.translate('NewCollection')}</button>}
            </div>
            <RequestState pending={query.isLoading} error={query.isError} retry={retry}
                empty={query.isSuccess && !items.length && !query.hasNextPage} />
            <div ref={itemsRef} className='cinemaGrid'>
                {items.map(item => <MediaCard key={item.Id} item={item}
                    to={cinemaUrl(scope.media, 'collections', { collection: item.Id, title: item.Name || '' })} />)}
            </div>
            <InfiniteScroll query={query} queryKey={JSON.stringify(scope)} itemsRef={itemsRef} />
        </>
    );
}

function CollectionHeader({ item, onManage }: Readonly<{ item: BaseItemDto; onManage?: ManageCollection }>) {
    const to = useDetailsUrl(item);
    const collectionsLocked = useCollectionOperationsDisabled();
    const onAdd = useCallback(() => onManage?.({ collectionId: item.Id }), [item.Id, onManage]);
    return (
        <div className='cinemaCollectionHero'>
            <Artwork item={item} />
            <div>
                <h1>{item.Name}</h1>
                <p>{item.Overview}</p>
                <div className='cinemaHeroActions'>
                    {onManage && <button className='cinemaButton cinemaButton-primary' onClick={onAdd}>
                        {globalize.translate('HeaderAddToCollection')}
                    </button>}
                    {!collectionsLocked && <Link className='cinemaButton' to={to}>{globalize.translate('CinemaDetails')}</Link>}
                </div>
            </div>
        </div>
    );
}

export function CollectionContents({ scope, id, onManage }: Readonly<{ scope: CinemaScope; id: string; onManage?: ManageCollection }>) {
    const query = useCinemaItems(scope, { parentId: undefined, ids: [id], includeItemTypes: [BaseItemKind.BoxSet], limit: 1 });
    const collection = query.data?.pages[0]?.Items?.[0];
    const [ removing, setRemoving ] = useState<BaseItemDto>();
    const { remove } = useCinemaCollectionMutations();
    const { refetch } = query;
    const { reset, mutate } = remove;
    const retry = useCallback(() => {
        void refetch();
    }, [refetch]);
    const onRemove = useCallback((item: BaseItemDto) => {
        reset();
        setRemoving(item);
    }, [reset]);
    const onClose = useCallback(() => setRemoving(undefined), []);
    const onConfirm = useCallback(() => {
        if (removing?.Id) {
            mutate({ collectionId: id, ids: [removing.Id] }, { onSuccess: onClose });
        }
    }, [id, mutate, onClose, removing?.Id]);

    return (
        <>
            <RequestState pending={query.isLoading} error={query.isError} retry={retry} empty={query.isSuccess && !collection} />
            {collection && (
                <>
                    <CollectionHeader item={collection} onManage={onManage} />
                    <Catalog scope={scope} collectionId={id} title={globalize.translate(scope.media === 'movies' ? 'Movies' : 'Shows')}
                        onRemove={onManage ? onRemove : undefined} />
                </>
            )}
            <Dialog open={!!removing} onClose={remove.isPending ? undefined : onClose} className='cinemaDialog'
                aria-labelledby='cinemaRemoveTitle' aria-describedby='cinemaRemoveHelp'>
                <DialogTitle id='cinemaRemoveTitle'>{globalize.translate('CinemaRemoveFromCollection')}</DialogTitle>
                <DialogContent>
                    <p>{removing?.Name}</p>
                    <p id='cinemaRemoveHelp'>{globalize.translate('CinemaRemoveHelp')}</p>
                    {remove.isError && <p role='alert'>{globalize.translate('CinemaSaveError')}</p>}
                </DialogContent>
                <DialogActions>
                    <button className='cinemaButton' disabled={remove.isPending} onClick={onClose}>{globalize.translate('ButtonCancel')}</button>
                    <button className='cinemaButton cinemaButton-primary' disabled={remove.isPending || !removing?.Id}
                        onClick={onConfirm}>{globalize.translate('ButtonRemove')}</button>
                </DialogActions>
            </Dialog>
        </>
    );
}
