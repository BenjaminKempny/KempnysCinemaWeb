import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import React, { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

import focusManager from 'components/focusManager';
import globalize from 'lib/globalize';

import { RequestState } from '../MediaCard';
import {
    CINEMA_THEMES, type CinemaDetail, type CinemaMedia, type CinemaTheme, cinemaUrl, DISCOVER_GROUPS, type DiscoverGroup, GENRE_SECTIONS,
    type GenreSection
} from '../navigation';
import type { CinemaScope } from '../utils';
import {
    useCinemaCollectionIndex, useCinemaLibraryIndex, useCinemaPeople, useCollectionRoles, useDiscoverAutos,
    useGenreSections, useHiddenGenres, usePrefetchCollectionIndex
} from './genreApi';
import GenreTile from './GenreTile';
import {
    arrangeBento, buildGenreSections, type GenreSections, type GenreSummary, placeBento, sectionBackdrops, sizeByCount,
    summarizePeople, type TileSize
} from './grouping';
import { decadeTitle, groupCount, groupTitle, sectionCount, sectionTitle, themeTitle, titleCount } from './labels';
import { useEnterZoom } from './useEnterZoom';
import { isDirectionalNavigation, useGenreBack } from './useGenreBack';
import { canZoom, playZoom, prefersReducedMotion, clearReturn, peekReturn, rememberOpen, rememberReturn, tileVisual, visibleArea } from './zoomOverlay';

import './genreBento.scss';

const OVERVIEW_IMAGE_WIDTH = 1600;
const MIN_STAGE_HEIGHT = 360;
/** Grid areas of the overview tiles, in the order of GENRE_SECTIONS; the stylesheet arranges them per tile count. */
const AREAS = [ 'a', 'b', 'c', 'd' ];
const CATEGORY_PARAM: Record<GenreSummary['kind'], (id: string, group?: DiscoverGroup) => CinemaDetail> = {
    genre: genre => ({ genre }),
    decade: decade => ({ decade }),
    collection: boxset => ({ boxset }),
    theme: theme => ({ theme: theme as CinemaTheme }),
    group: group => ({ group: group as DiscoverGroup }),
    person: (person, group) => ({ person, group })
};
const tileMeta = (tile: GenreSummary, media: CinemaMedia) =>
    (tile.kind === 'group' ? groupCount(tile.id as DiscoverGroup, tile.count) : titleCount(tile.count, media));
const SKELETON_SIZES: TileSize[] = [ 'large', 'wide', 'small', 'wide', 'small', 'wide', 'small', 'large', 'wide' ];

/** Scroll offsets of the genre levels per history entry, so "back" returns to the same spot. */
const scrollPositions = new Map<string, number>();

type Phase = 'idle' | 'opening' | 'closing';

interface Transition {
    id: number;
    ready: boolean;
    /** The section whose sub categories are shown, or null for the overview. */
    shown: GenreSection | null;
    phase: Phase;
    /** The overview tile the zoom starts from or returns to. */
    tile?: GenreSection;
    /** Where focus goes once the transition is over. */
    focus?: 'first' | 'tile';
}

/** Tracks how many columns the auto-fill grid currently resolves to (0 while unknown). */
function useGridColumns() {
    const [ grid, setGrid ] = useState<HTMLDivElement | null>(null);
    const [ columns, setColumns ] = useState(0);
    useLayoutEffect(() => {
        if (!grid) return;
        const update = () => setColumns(getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length);
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, [grid]);
    return [ setGrid, columns ] as const;
}

/** Height that lets the overview fill the rest of the page without scrolling. */
function useStageHeight(stageRef: RefObject<HTMLDivElement>, ready: boolean) {
    const [ height, setHeight ] = useState<number>();
    useLayoutEffect(() => {
        const stage = stageRef.current;
        const page = stage?.closest<HTMLElement>('.cinemaPage');
        if (!stage || !page) return;
        const measure = () => {
            const top = stage.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
            let below = 0;
            for (let element = stage.parentElement; element && element !== page; element = element.parentElement) {
                const style = getComputedStyle(element);
                below += (Number.parseFloat(style.paddingBottom) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
            }
            setHeight(Math.max(MIN_STAGE_HEIGHT, Math.floor(page.clientHeight - top - below)));
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [ stageRef, ready ]);
    return height;
}

function BentoSkeleton() {
    return (
        <div className='bentoGrid' role='status' aria-label={globalize.translate('CinemaLoading')}>
            {SKELETON_SIZES.map((size, position) => (
                // eslint-disable-next-line react/no-array-index-key
                <span key={position} className={`bentoTile bentoTile-${size} bentoTile-skeleton`} />
            ))}
        </div>
    );
}

function OverviewSkeleton() {
    return (
        <div className='genreMain' data-count={4} role='status' aria-label={globalize.translate('CinemaLoading')}>
            {AREAS.map(area => <span key={area} className='bentoTile genreMainTile bentoTile-skeleton' style={{ gridArea: area }} />)}
        </div>
    );
}

/** Second level: the sub categories of one section as a mixed size bento. */
function SectionBento({ section, group, summaries, media, entering, leaving, onIntent, onPlaced }: Readonly<{
    section: GenreSection;
    /** The people group whose directors or actors are shown. */
    group?: DiscoverGroup;
    summaries: readonly GenreSummary[];
    media: CinemaMedia;
    entering: boolean;
    leaving: boolean;
    onIntent?: () => void;
    /** Called before paint once every tile has its final place. */
    onPlaced?: (grid: HTMLElement) => void;
}>) {
    const [ gridRef, columns ] = useGridColumns();
    // Genres are ranked by size; decades and collections keep their order and are only sized by count.
    const tiles = useMemo(() => (section === 'genres' ? arrangeBento(summaries) : sizeByCount(summaries)), [section, summaries]);
    // Once the column count is known every tile gets an explicit area, so the last rows end without gaps.
    const placements = useMemo(() => (columns ? placeBento(tiles.map(({ size }) => size), columns) : undefined), [columns, tiles]);
    const grid = useRef<HTMLDivElement | null>(null);
    const setGrid = useCallback((element: HTMLDivElement | null) => {
        grid.current = element;
        gridRef(element);
    }, [gridRef]);
    useLayoutEffect(() => {
        if (placements && grid.current) onPlaced?.(grid.current);
    }, [ onPlaced, placements ]);
    // The category view zooms out of the tile it was opened from.
    const onClick = useCallback((event: React.MouseEvent) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const tile = (event.target as Element).closest<HTMLElement>('a.bentoTile');
        const to = tile?.getAttribute('data-focus-key');
        if (tile && to) rememberOpen(to, tile.getBoundingClientRect(), tileVisual(tile));
    }, []);
    const className = [ 'bentoGrid', 'genreSectionGrid', entering && 'is-entering', leaving && 'is-leaving' ].filter(Boolean).join(' ');
    return (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div ref={setGrid} className={className} data-focus-region={`genre-${group ?? section}`} onClick={onClick}>
            {tiles.map(({ tile, size }, index) => {
                const place = placements?.[index];
                const style = {
                    '--tile-index': Math.min(index, 14),
                    ...(place && { gridArea: `${place.row} / ${place.column} / span ${place.rows} / span ${place.columns}` })
                } as CSSProperties;
                return (
                    <GenreTile key={`${tile.kind}:${tile.id}`} size={place?.size ?? size} style={style} title={tile.name}
                        meta={tileMeta(tile, media)} backdrop={tile.backdrop} eager={index < 6} onIntent={onIntent}
                        to={cinemaUrl(media, 'genres', { ...CATEGORY_PARAM[tile.kind](tile.id, group), section, title: tile.name })} />
                );
            })}
        </div>
    );
}

/** The transition that follows when the URL shows `section`; the same object while nothing changes. */
function nextTransition(current: Transition, section: GenreSection | null): Transition {
    if (!current.ready) return { ...current, ready: true, shown: section, phase: 'idle' };
    if (section === current.shown) return current;
    const id = current.id + 1;
    const phase = (animated: Phase): Phase => (prefersReducedMotion() ? 'idle' : animated);
    if (section && !current.shown) return { id, ready: true, shown: section, phase: phase('opening'), tile: section, focus: 'first' };
    if (!section && current.shown) return { id, ready: true, shown: null, phase: phase('closing'), tile: current.shown, focus: 'tile' };
    return { id, ready: true, shown: section, phase: 'idle', focus: 'first' };
}

/** After a transition focus moves on: into the section for remote and keyboard users, or back to the tile it came from. */
function useTransitionFocus(transition: Transition, stageRef: RefObject<HTMLDivElement>, mainRef: RefObject<HTMLDivElement>) {
    const focused = useRef(transition.id);
    useLayoutEffect(() => {
        if (transition.phase !== 'idle' || focused.current === transition.id || !transition.focus) return;
        focused.current = transition.id;
        const target = transition.focus === 'tile' ?
            mainRef.current?.querySelector<HTMLElement>(`[data-section="${transition.tile}"]`) :
            isDirectionalNavigation() && stageRef.current?.querySelector<HTMLElement>('.genreSectionGrid .bentoTile');
        if (target) focusManager.focus(target);
    }, [ mainRef, stageRef, transition ]);
}

/** Remembers the scroll offset of every level and brings it back when returning through the history. */
function useScrollMemory(stageRef: RefObject<HTMLDivElement>, ready: boolean) {
    const location = useLocation();
    const navigationType = useNavigationType();
    const restored = useRef(false);
    useLayoutEffect(() => {
        const page = stageRef.current?.closest<HTMLElement>('.cinemaPage');
        if (!page || !ready || restored.current) return;
        restored.current = true;
        const saved = scrollPositions.get(location.key);
        if (navigationType === 'POP' && saved !== undefined) page.scrollTop = saved;
    }, [ location.key, navigationType, ready, stageRef ]);
    useEffect(() => {
        const page = stageRef.current?.closest<HTMLElement>('.cinemaPage');
        if (!page) return;
        const remember = () => {
            scrollPositions.set(location.key, page.scrollTop);
            if (scrollPositions.size > 30) scrollPositions.delete(scrollPositions.keys().next().value as string);
        };
        page.addEventListener('scroll', remember, { passive: true });
        return () => page.removeEventListener('scroll', remember);
    }, [ location.key, stageRef ]);
}

const mainTileClass = (entry: GenreSection, phase: Phase, tile?: GenreSection) => {
    if (phase === 'idle') return 'genreMainTile';
    if (entry === tile) return 'genreMainTile is-zoomSource';
    return phase === 'opening' ? 'genreMainTile is-receding' : 'genreMainTile is-returning';
};

interface ExplorerRefs {
    stageRef: RefObject<HTMLDivElement>;
    mainRef: RefObject<HTMLDivElement>;
}

/** Plays the zoom between the overview and a section and settles the transition once it is over. */
function useZoom(transition: Transition, setTransition: React.Dispatch<React.SetStateAction<Transition>>, refs: ExplorerRefs) {
    const location = useLocation();
    const { phase, tile } = transition;
    const { stageRef, mainRef } = refs;
    useLayoutEffect(() => {
        if (phase === 'idle' || !tile) return;
        const finish = () => setTransition(current => (current.phase === phase ? { ...current, phase: 'idle' } : current));
        const stage = stageRef.current;
        const main = mainRef.current;
        const source = main?.querySelector<HTMLElement>(`[data-section="${tile}"]`);
        const host = stage?.closest<HTMLElement>('.cinemaHome');
        if (!stage || !main || !source || !host || !canZoom(source)) {
            finish();
            return;
        }
        // Zooming out starts from where the overview was left, so the tile is back in its place.
        const page = stage.closest<HTMLElement>('.cinemaPage');
        if (phase === 'closing' && page) page.scrollTop = scrollPositions.get(location.key) ?? 0;
        const tileBox = source.getBoundingClientRect();
        const fullBox = main.getBoundingClientRect();
        const opening = phase === 'opening';
        return playZoom({
            host, visual: tileVisual(source), direction: opening ? 'in' : 'out', onArrive: finish,
            from: opening ? tileBox : fullBox, to: opening ? fullBox : tileBox
        });
    }, [ location.key, mainRef, phase, setTransition, stageRef, tile ]);
}

/** The overview tiles and the sub category bento. */
function ExplorerContent({ transition, sections, available, backdrops, media, refs, onIntent, onPlaced }: Readonly<{
    transition: Transition;
    sections: GenreSections;
    available: readonly GenreSection[];
    backdrops: Partial<Record<GenreSection, BaseItemDto>>;
    media: CinemaMedia;
    refs: ExplorerRefs;
    onIntent?: () => void;
    onPlaced?: (grid: HTMLElement) => void;
}>) {
    const { phase, shown, tile } = transition;
    const subSection = shown ?? (phase === 'closing' ? tile : undefined);
    return (
        <>
            {subSection && phase !== 'opening' && (
                <SectionBento section={subSection} summaries={sections[subSection]} media={media}
                    entering={transition.focus === 'first' && phase === 'idle' && transition.id > 0} leaving={phase === 'closing'}
                    onIntent={onIntent} onPlaced={onPlaced} />
            )}
            <div ref={refs.mainRef} className={phase === 'idle' ? 'genreMain' : `genreMain is-${phase}`} data-count={available.length}
                data-focus-region='genre-sections' hidden={!!shown && phase === 'idle'}>
                {available.map((entry, index) => (
                    <GenreTile key={entry} section={entry} size='large' className={mainTileClass(entry, phase, tile)}
                        style={{ gridArea: AREAS[index] }} title={sectionTitle(entry)} meta={sectionCount(entry, sections[entry].length)}
                        backdrop={backdrops[entry]} eager imageWidth={OVERVIEW_IMAGE_WIDTH} to={cinemaUrl(media, 'genres', { section: entry })} />
                ))}
            </div>
        </>
    );
}

/**
 * The library and collections, split into the visible, non-empty sections of the genres tab. The people credits are
 * large, so only "Discover" (where the people groups live) waits for them.
 */
function useExplorerData(scope: CinemaScope, section: GenreSection | null) {
    const { media } = scope;
    const library = useCinemaLibraryIndex(scope);
    const visible = useGenreSections();
    const { discover, hidden: hiddenCollections } = useCollectionRoles();
    const autos = useDiscoverAutos();
    const hiddenGenres = useHiddenGenres();
    const needsCollections = visible.collections || visible.discover;
    const { query: collections } = useCinemaCollectionIndex(scope, library.isSuccess && needsCollections);
    const prefetchCollections = usePrefetchCollectionIndex(scope);
    const groups = useMemo(() => (visible.discover ? DISCOVER_GROUPS.filter(group => autos[group]) : []), [autos, visible.discover]);
    const people = useCinemaPeople(scope, library.isSuccess && groups.length > 0);
    const peopleSettled = !groups.length || people.isSuccess || people.isError;
    // Only a level that starts in "Discover" waits; otherwise the credits load in the background while the overview is shown.
    const [ startsInDiscover ] = useState(section === 'discover');
    const ready = library.isSuccess && (!needsCollections || collections.isSuccess || collections.isError)
        && (!startsInDiscover || peopleSettled);
    const sections: GenreSections = useMemo(() => buildGenreSections(library.data ?? [], collections.data ?? [], {
        hiddenGenres, discover, hiddenCollections, decadeLabel: decadeTitle, media,
        themes: CINEMA_THEMES.filter(theme => autos[theme]),
        themeLabel: theme => themeTitle(theme, media),
        groups, groupLabel: groupTitle, people: people.data
    }), [autos, collections.data, discover, groups, hiddenCollections, hiddenGenres, library.data, media, people.data]);
    const available = useMemo(() => GENRE_SECTIONS.filter(entry => visible[entry] && sections[entry].length > 0), [sections, visible]);
    const backdrops = useMemo(() => sectionBackdrops(sections, available), [available, sections]);
    return { library, people, ready, sections, available, backdrops, needsCollections, prefetchCollections };
}

/** The heading of the current level; within a section also the way back up (hidden on TV, where the remote does that). */
function ExplorerHeader({ media, section, group }: Readonly<{ media: CinemaMedia; section: GenreSection | null; group?: DiscoverGroup }>) {
    let parent: string | undefined;
    if (group) parent = cinemaUrl(media, 'genres', { section: 'discover' });
    else if (section) parent = cinemaUrl(media, 'genres');
    const goUp = useGenreBack(parent);
    const mediaTitle = globalize.translate(media === 'movies' ? 'Movies' : 'Shows');
    let heading = mediaTitle;
    if (group) heading = groupTitle(group);
    else if (section) heading = sectionTitle(section);
    return (
        <div className='genreExplorerHeader'>
            <h1 key={heading} className='genreHeading'>{heading}</h1>
            {parent && (
                <button type='button' className='cinemaButton genreBackButton' onClick={goUp}>
                    <ArrowBackRounded />{globalize.translate('ButtonBack')}
                </button>
            )}
        </div>
    );
}

/**
 * Coming back from a category, the section zooms out of the whole content area into the category's tile.
 * The returned callback runs once the section bento is placed, so the tile is measured where it stays.
 */
function useReturnZoom(stageRef: RefObject<HTMLDivElement>) {
    const stop = useRef<() => void>();
    // StrictMode tears effects down once right after mounting; the zoom then simply starts again.
    useEffect(() => () => {
        stop.current?.();
        stop.current = undefined;
    }, []);
    return useCallback((grid: HTMLElement) => {
        const url = peekReturn();
        const tile = url ? [...grid.querySelectorAll<HTMLElement>('a.bentoTile')].find(entry => entry.getAttribute('data-focus-key') === url) : undefined;
        const stage = stageRef.current;
        const host = stage?.closest<HTMLElement>('.cinemaHome');
        if (!url || stop.current) return;
        clearReturn();
        if (!tile || !stage || !host || !canZoom(tile)) return;
        let arrived = false;
        const reveal = () => {
            arrived = true;
            tile.classList.remove('is-zoomSource');
            grid.classList.remove('is-returning');
        };
        tile.classList.add('is-zoomSource');
        grid.classList.add('is-returning');
        const cancel = playZoom({
            host, visual: tileVisual(tile), direction: 'out', from: visibleArea(stage, true), to: tile.getBoundingClientRect(),
            onArrive: reveal
        });
        stop.current = () => {
            cancel();
            // Torn down before landing (StrictMode remount): keep the return so the next mount plays it.
            if (!arrived) rememberReturn(url);
            reveal();
        };
    }, [stageRef]);
}

/** Third level within "Discover": the directors or actors of a people group, zoomed into from the group's tile. */
function GroupBento({ group, summaries, media, onPlaced }: Readonly<{
    group: DiscoverGroup;
    summaries: readonly GenreSummary[];
    media: CinemaMedia;
    onPlaced: (grid: HTMLElement) => void;
}>) {
    const root = useRef<HTMLDivElement>(null);
    const entering = useEnterZoom(root);
    const navigationType = useNavigationType();
    // Remote and keyboard users land on the first person; going back restores the earlier focus instead.
    useEffect(() => {
        const first = root.current?.querySelector<HTMLElement>('.bentoTile');
        if (navigationType !== 'POP' && first && isDirectionalNavigation()) focusManager.focus(first);
    }, [navigationType]);
    return (
        <div ref={root} className='genreGroup'>
            {summaries.length ?
                <SectionBento section='discover' group={group} summaries={summaries} media={media} entering={entering} leaving={false}
                    onPlaced={onPlaced} /> :
                <RequestState empty />}
        </div>
    );
}

/** The section the explorer shows; people groups live in "Discover", unknown or empty sections fall back to the overview. */
function resolveSection(section: GenreSection | null, group: DiscoverGroup | null, ready: boolean, available: readonly GenreSection[]) {
    if (group) return 'discover';
    return section && (!ready || available.includes(section)) ? section : null;
}

type ExplorerData = ReturnType<typeof useExplorerData>;

/** What the stage shows: an error, a skeleton, the overview with its sections, or the people of a group. */
function ExplorerBody({ data, scope, section, group, transition, refs, onPlaced }: Readonly<{
    data: ExplorerData;
    scope: CinemaScope;
    section: GenreSection | null;
    group: DiscoverGroup | null;
    transition: Transition;
    refs: ExplorerRefs;
    onPlaced: (grid: HTMLElement) => void;
}>) {
    const { library, people, ready, sections, available, backdrops, needsCollections, prefetchCollections } = data;
    const peopleFailed = !!group && people.isError;
    const members = useMemo(() => (group && people.data ? summarizePeople(library.data ?? [], people.data[group]) : []),
        [group, library.data, people.data]);
    const retry = useCallback(() => {
        void (peopleFailed ? people.refetch() : library.refetch());
    }, [library, people, peopleFailed]);
    if (library.isError || peopleFailed) return <RequestState error retry={retry} />;
    if (!ready) return section || group ? <BentoSkeleton /> : <OverviewSkeleton />;
    if (group) return <GroupBento group={group} summaries={members} media={scope.media} onPlaced={onPlaced} />;
    if (!available.length) return <RequestState empty />;
    return <ExplorerContent transition={transition} sections={sections} available={available} backdrops={backdrops} media={scope.media}
        refs={refs} onIntent={needsCollections ? undefined : prefetchCollections} onPlaced={onPlaced} />;
}

/**
 * The genres tab: an overview of up to four large sections (genres, decades, collections, discover) that zooms
 * into a bento of the chosen section's sub categories. The section lives in the URL, so the history, the remote's
 * back key and deep links all move exactly one level at a time.
 */
export default function GenreBentoCanvas({ scope, section = null, group = null }: Readonly<{
    scope: CinemaScope;
    section?: GenreSection | null;
    /** A people group of "Discover"; the explorer then shows its directors or actors. */
    group?: DiscoverGroup | null;
}>) {
    const data = useExplorerData(scope, group ? 'discover' : section);
    const { ready, available } = data;
    const stageRef = useRef<HTMLDivElement>(null);
    const mainRef = useRef<HTMLDivElement>(null);
    const stageHeight = useStageHeight(stageRef, ready);
    const activeSection = resolveSection(section, group, ready, available);

    const [ transition, setTransition ] = useState<Transition>(() => ({ id: 0, ready, shown: activeSection, phase: 'idle' }));
    // Derive the transition from the URL while rendering, so the first frame of a zoom is already correct.
    const next = ready ? nextTransition(transition, activeSection) : transition;
    if (next !== transition) setTransition(next);
    const { phase, shown } = transition;

    useZoom(transition, setTransition, { stageRef, mainRef });
    const onPlaced = useReturnZoom(stageRef);
    useTransitionFocus(transition, stageRef, mainRef);
    useScrollMemory(stageRef, ready);

    const style = stageHeight ? { '--genre-stage-height': `${stageHeight}px` } as CSSProperties : undefined;
    return (
        <div className={`genreExplorer ${shown ? 'is-section' : 'is-overview'}`} style={style}
            data-focus-owner={phase === 'idle' ? undefined : ''}>
            <ExplorerHeader media={scope.media} section={shown} group={group ?? undefined} />
            <div ref={stageRef} className='genreStage'>
                <ExplorerBody data={data} scope={scope} section={section} group={group} transition={transition}
                    refs={{ stageRef, mainRef }} onPlaced={onPlaced} />
            </div>
        </div>
    );
}
