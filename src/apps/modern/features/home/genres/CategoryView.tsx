import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import CasinoOutlined from '@mui/icons-material/CasinoOutlined';
import React, { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import focusManager from 'components/focusManager';
import globalize from 'lib/globalize';

import type { CollectionEditorOptions } from '../CollectionManager';
import InfiniteScroll from '../InfiniteScroll';
import MediaCard, { RequestState, useDetailsUrl } from '../MediaCard';
import { type CinemaMedia, cinemaUrl, type DiscoverGroup, type GenreSection } from '../navigation';
import type { CinemaScope } from '../utils';
import CollectionStackCard from './CollectionStackCard';
import ExpandedCollectionBento from './ExpandedCollectionBento';
import { useCinemaCollectionIndex, useCinemaLibraryIndex, useCinemaPeople } from './genreApi';
import { TileBackdrop } from './GenreTile';
import {
    type CinemaTheme,
    categoryItems,
    groupByCollection,
    pickHighlights,
    sortByAdded,
    sortByName,
    type TileSize
} from './grouping';
import { decadeTitle, themeTitle } from './labels';
import { useEnterZoom } from './useEnterZoom';
import { useGenreBack } from './useGenreBack';

import './genreBento.scss';

const PAGE_SIZE = 48;

function HighlightTile({ item, label, size, children }: Readonly<React.PropsWithChildren<{
    item: BaseItemDto;
    label: string;
    size: TileSize;
}>>) {
    const to = useDetailsUrl(item);
    const meta = [item.ProductionYear, item.CommunityRating ? `\u2605 ${item.CommunityRating.toFixed(1)}` : undefined]
        .filter(Boolean).join(' \u00b7 ');
    return (
        <div className={`bentoTile bentoTile-${size} highlightTile`}>
            <Link to={to} className='highlightTileLink' data-focus-key={`highlight:${label}`}>
                <TileBackdrop item={item} size={size} eager />
                <span className='bentoTileShade' aria-hidden='true' />
                <span className='bentoTileContent'>
                    <span className='bentoTileEyebrow'>{label}</span>
                    <span className='bentoTileTitle'>{item.Name}</span>
                    {meta && <span className='bentoTileMeta'><span>{meta}</span></span>}
                </span>
            </Link>
            {children}
        </div>
    );
}

function CategoryHighlights({ items }: Readonly<{ items: readonly BaseItemDto[] }>) {
    const { top, recent, random } = useMemo(() => pickHighlights(items), [items]);
    // Shuffling suggestions is not security relevant.
    // eslint-disable-next-line sonarjs/pseudo-random
    const [ seed, setSeed ] = useState(() => Math.random());
    const randomItem = random.length ? random[Math.floor(seed * random.length) % random.length] : undefined;
    const reroll = useCallback(() => {
        setSeed(current => {
            if (random.length < 2) return current;
            // Pick a different candidate than the current one.
            const offset = 1 + Math.floor(Math.random() * (random.length - 1)); // eslint-disable-line sonarjs/pseudo-random
            return ((Math.floor(current * random.length) + offset) % random.length + 0.5) / random.length;
        });
    }, [random.length]);
    if (!top && !recent && !randomItem) return null;
    return (
        <div className={`categoryHighlights ${recent ? 'has-recent' : 'is-pair'}`} data-focus-region='highlights'>
            {top && <HighlightTile item={top} size='large' label={globalize.translate('CinemaTopPick')} />}
            {recent && <HighlightTile item={recent} size='wide' label={globalize.translate('CinemaLastWatched')} />}
            {randomItem && (
                <HighlightTile item={randomItem} size={recent ? 'wide' : 'large'} label={globalize.translate('CinemaRandomPick')}>
                    {random.length > 1 && <button type='button' className='cinemaIconButton highlightReroll' onClick={reroll}
                        aria-label={globalize.translate('CinemaShuffle')}><CasinoOutlined /></button>}
                </HighlightTile>
            )}
        </div>
    );
}

function CategoryToolbar({ media, title, section, group }: Readonly<{
    media: CinemaMedia;
    title: string;
    section?: GenreSection | null;
    group?: DiscoverGroup;
}>) {
    const goUp = useGenreBack(cinemaUrl(media, 'genres', section ? { section, group } : undefined));
    return (
        <div className='categoryToolbar' data-focus-region='category-toolbar'>
            <h1 className='categoryHeading genreHeading'>{title}</h1>
            <button type='button' className='cinemaButton genreBackButton' onClick={goUp}>
                <ArrowBackRounded />{globalize.translate('ButtonBack')}
            </button>
        </div>
    );
}

export default function CategoryView({ scope, genreId, theme, decade, boxSetId, group, personId, title, section, onManage }: Readonly<{
    scope: CinemaScope;
    genreId?: string;
    theme?: CinemaTheme;
    decade?: number;
    /** A collection the user shows as a genre. */
    boxSetId?: string;
    /** A director or actor of a "Discover" people group. */
    group?: DiscoverGroup;
    personId?: string;
    title?: string;
    /** The section of the genres tab this category was opened from. */
    section?: GenreSection | null;
    onManage?: (options: CollectionEditorOptions) => void;
}>) {
    const library = useCinemaLibraryIndex(scope);
    const { query: collections, index } = useCinemaCollectionIndex(scope, true, boxSetId);
    const people = useCinemaPeople(scope, !!(group && personId));
    const person = useMemo(() => (group && personId ? people.data?.[group].find(entry => entry.id === personId) : undefined),
        [group, people.data, personId]);
    const [ expanded, setExpanded ] = useState<string>();
    const [ limit, setLimit ] = useState(PAGE_SIZE);
    const grid = useRef<HTMLDivElement>(null);
    const root = useRef<HTMLElement>(null);
    const entering = useEnterZoom(root);

    const boxSet = useMemo(() => (boxSetId ? collections.data?.find(entry => entry.item.Id === boxSetId) : undefined),
        [boxSetId, collections.data]);
    const memberIds = useMemo(() => {
        if (personId) return new Set(person?.itemIds);
        if (!boxSetId) return undefined;
        return new Set(boxSet?.members.flatMap(member => (member.Id ? [member.Id] : [])));
    }, [boxSet, boxSetId, person, personId]);
    const items = useMemo(() => categoryItems(library.data ?? [], { genreId, theme, decade, memberIds }, scope.media),
        [library.data, genreId, theme, decade, memberIds, scope.media]);
    const categoryIds = useMemo(() => new Set(items.flatMap(item => (item.Id ? [item.Id] : []))), [items]);
    // A failed collection index only disables grouping; the titles themselves stay usable.
    const groupingIndex = collections.isError ? undefined : index;
    const entries = useMemo(
        () => groupByCollection(theme === 'new' ? sortByAdded(items) : sortByName(items), groupingIndex),
        [items, groupingIndex, theme]
    );

    const genreName = useMemo(() => {
        if (theme) return themeTitle(theme, scope.media);
        if (decade) return decadeTitle(decade);
        if (boxSetId) return boxSet?.item.Name || title || globalize.translate('CinemaCollection');
        if (personId) return person?.name || title || '';
        for (const item of items) {
            const name = item.GenreItems?.find(genre => genre.Id === genreId)?.Name;
            if (name) return name;
        }
        return title || globalize.translate('Genres');
    }, [boxSet, boxSetId, decade, genreId, items, person, personId, scope.media, theme, title]);

    const onToggle = useCallback((id: string) => setExpanded(current => (current === id ? undefined : id)), []);
    const onClose = useCallback(() => {
        const id = expanded;
        setExpanded(undefined);
        requestAnimationFrame(() => {
            const stack = grid.current?.querySelector<HTMLElement>(`[data-focus-key="stack:${id}"]`);
            if (stack) focusManager.focus(stack);
        });
    }, [expanded]);
    const onAdd = useCallback((item: BaseItemDto) => onManage?.({ item }), [onManage]);
    const retry = useCallback(() => {
        if (library.isError) void library.refetch();
        else if (personId && people.isError) void people.refetch();
        else void collections.refetch();
    }, [collections, library, people, personId]);

    const pending = library.isPending || collections.isPending || (!!personId && people.isPending);
    // Without the collection index a collection category has no members to show; the same goes for people.
    const failed = library.isError || (!!boxSetId && collections.isError) || (!!personId && people.isError);
    const visible = entries.slice(0, limit);
    // Client side paging through the cached entries; InfiniteScroll re-arms once per "page".
    const pager = useMemo(() => ({
        data: { pages: Array.from({ length: Math.ceil(limit / PAGE_SIZE) }) },
        hasNextPage: limit < entries.length,
        isFetching: false,
        isError: false,
        fetchNextPage: async () => setLimit(current => current + PAGE_SIZE)
    }), [entries.length, limit]);

    return (
        <section ref={root} className={entering ? 'cinemaCatalog categoryView is-zoomEntering' : 'cinemaCatalog categoryView'}
            data-focus-region='catalog'>
            <CategoryToolbar media={scope.media} title={genreName} section={section} group={group} />
            {library.isSuccess && !(boxSetId && collections.isPending) && !(personId && !people.isSuccess) && <CategoryHighlights items={items} />}
            {pending && !failed ? (
                <div className='cinemaGrid categoryGrid' role='status' aria-label={globalize.translate('CinemaLoading')}>
                    {Array.from({ length: 12 }, (_, position) => <span key={position} className='categorySkeleton' />)}
                </div>
            ) : (
                <RequestState error={failed} retry={retry}
                    empty={!failed && library.isSuccess && !entries.length} />
            )}
            {!pending && !failed && (
                <div ref={grid} className='cinemaGrid categoryGrid'>
                    {visible.map(entry => {
                        if (entry.type === 'item') {
                            return <MediaCard key={entry.key} item={entry.item} onAdd={onManage ? onAdd : undefined} />;
                        }
                        const id = entry.collection.item.Id || '';
                        const bentoId = `collectionBento-${id}`;
                        return (
                            <Fragment key={entry.key}>
                                <CollectionStackCard collection={entry.collection} media={scope.media}
                                    expanded={expanded === id} controls={bentoId} onToggle={onToggle} />
                                {expanded === id && <ExpandedCollectionBento id={bentoId} collection={entry.collection}
                                    media={scope.media} categoryIds={categoryIds} onClose={onClose} />}
                            </Fragment>
                        );
                    })}
                </div>
            )}
            {!pending && <InfiniteScroll query={pager} queryKey={JSON.stringify([genreId, theme, decade, boxSetId, personId])} itemsRef={grid} />}
        </section>
    );
}
