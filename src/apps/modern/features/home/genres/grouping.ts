import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import type { CinemaMedia, CinemaTheme, DiscoverGroup, GenreSection } from '../navigation';

export type { CinemaTheme } from '../navigation';
export type TileSize = 'large' | 'wide' | 'small';

/**
 * Genres from the metadata, release decades, collections, computed themes ("Discover"), the people groups of
 * "Discover" (directors, actors) and the people within such a group.
 */
export type CategoryKind = 'genre' | 'decade' | 'collection' | 'theme' | 'group' | 'person';

export interface GenreSummary {
    kind: CategoryKind;
    id: string;
    name: string;
    count: number;
    /** Highest rated title with a (usually text free) backdrop. */
    backdrop?: BaseItemDto;
}

/** A director or actor with the titles of the library they worked on. */
export interface CinemaPerson {
    id: string;
    name: string;
    itemIds: string[];
}

export type CinemaPeople = Record<DiscoverGroup, CinemaPerson[]>;

export interface CinemaCollection {
    item: BaseItemDto;
    /** All parts of the collection in release order. */
    members: BaseItemDto[];
}

export interface CollectionIndex {
    collections: ReadonlyMap<string, CinemaCollection>;
    /** Maps an item ID to the one collection it is grouped under. */
    byItem: ReadonlyMap<string, string>;
}

export type CategoryEntry =
    | { type: 'item'; key: string; item: BaseItemDto }
    | { type: 'collection'; key: string; collection: CinemaCollection; matched: ReadonlySet<string> };

export interface CategoryFilter {
    genreId?: string;
    theme?: CinemaTheme;
    decade?: number;
    /** Members of a collection that is used as a genre. */
    memberIds?: ReadonlySet<string>;
}

const TICKS_PER_MINUTE = 600_000_000;
/** Movies up to 90 minutes, series with episodes up to 30 minutes count as "short". */
export const SHORT_MINUTES: Record<CinemaMedia, number> = { movies: 90, series: 30 };
/** Movies over two hours, series with episodes over an hour count as "long". */
export const LONG_MINUTES: Record<CinemaMedia, number> = { movies: 120, series: 60 };
/** "Recently added" holds the newest titles of the library. */
export const NEW_LIMIT = 30;
/** A person gets an own category from this many titles on. */
export const MIN_PERSON_TITLES = 4;
export const TOP_RATING = 7.5;

const isPlayed = (item: BaseItemDto) => !!item.UserData?.Played;
const rating = (item: BaseItemDto) => item.CommunityRating ?? 0;
const hasBackdrop = (item: BaseItemDto) => !!item.BackdropImageTags?.length;
const sortName = (item: BaseItemDto) => item.SortName || item.Name || '';

/**
 * Picks a stable, mood setting backdrop: the best rated title that has one.
 * Titles in `used` are skipped while others remain, so neighbouring tiles do not repeat an image.
 */
export function pickBackdrop(items: readonly BaseItemDto[], used?: Set<string>): BaseItemDto | undefined {
    let best: BaseItemDto | undefined;
    let fallback: BaseItemDto | undefined;
    const better = (item: BaseItemDto, current?: BaseItemDto) => !current || rating(item) > rating(current)
        || (rating(item) === rating(current) && sortName(item).localeCompare(sortName(current)) < 0);
    for (const item of items) {
        if (!hasBackdrop(item)) continue;
        if (better(item, fallback)) fallback = item;
        if (!(item.Id && used?.has(item.Id)) && better(item, best)) best = item;
    }
    const picked = best ?? fallback;
    if (picked?.Id) used?.add(picked.Id);
    return picked;
}

/** Genres ranked by title count; `hidden` genres are skipped. */
export function summarizeGenres(items: readonly BaseItemDto[], used = new Set<string>(), hidden: ReadonlySet<string> = new Set()): GenreSummary[] {
    const genres = new Map<string, { id: string; name: string; items: BaseItemDto[] }>();
    for (const item of items) {
        for (const genre of item.GenreItems ?? []) {
            if (!genre.Id || hidden.has(genre.Id)) continue;
            let entry = genres.get(genre.Id);
            if (!entry) {
                entry = { id: genre.Id, name: genre.Name || '', items: [] };
                genres.set(genre.Id, entry);
            }
            entry.items.push(item);
        }
    }
    return [...genres.values()]
        .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name))
        .map(({ id, name, items: genreItems }) => ({
            kind: 'genre' as const, id, name, count: genreItems.length, backdrop: pickBackdrop(genreItems, used)
        }));
}

type TilePattern = readonly TileSize[];

/**
 * Rotating 7-tile patterns (1 large, 3 wide, 3 small), so big and medium tiles slightly outnumber the small
 * ones. With dense grid flow they put the large tile on the left, in the middle and on the right in turn.
 */
const BENTO_PATTERNS: readonly TilePattern[] = [
    [ 'large', 'wide', 'small', 'wide', 'small', 'wide', 'small' ],
    [ 'wide', 'small', 'large', 'small', 'wide', 'small', 'wide' ],
    [ 'small', 'wide', 'wide', 'small', 'large', 'wide', 'small' ]
];

const PATTERN_LENGTH = BENTO_PATTERNS[0].length;
const PATTERN_SIZES: readonly TileSize[] = [ 'large', 'wide', 'wide', 'wide', 'small', 'small', 'small' ];

/**
 * Lays ranked tiles out chunk by chunk, so categories with few titles stay at the bottom. In every chunk
 * the largest category becomes the large tile, the next three the wide ones and the rest small.
 */
export function arrangeBento<T>(ranked: readonly T[]): { tile: T; size: TileSize }[] {
    const arranged: { tile: T; size: TileSize }[] = [];
    const fallback: TileSize[] = [ 'small', 'wide', 'large' ];
    for (let start = 0, chunk = 0; start < ranked.length; start += PATTERN_LENGTH, chunk++) {
        const tiles = ranked.slice(start, start + PATTERN_LENGTH);
        const queues: Record<TileSize, T[]> = { large: [], wide: [], small: [] };
        tiles.forEach((tile, position) => {
            queues[PATTERN_SIZES[position]].push(tile);
        });
        for (const slot of BENTO_PATTERNS[chunk % BENTO_PATTERNS.length]) {
            const size = queues[slot].length ? slot : fallback.find(other => queues[other].length);
            if (!size) break;
            arranged.push({ tile: queues[size].shift() as T, size });
        }
    }
    return arranged;
}

/**
 * Keeps the given order (e.g. decades newest first) and sizes the tiles by count instead: in every chunk
 * of seven the biggest becomes large, the next three wide and the rest small.
 */
export function sizeByCount<T extends { count: number }>(tiles: readonly T[]): { tile: T; size: TileSize }[] {
    const sized: { tile: T; size: TileSize }[] = [];
    for (let start = 0; start < tiles.length; start += PATTERN_LENGTH) {
        const chunk = tiles.slice(start, start + PATTERN_LENGTH);
        const rank = chunk.map((tile, position) => ({ tile, position }))
            .sort((a, b) => b.tile.count - a.tile.count || a.position - b.position);
        const sizes: TileSize[] = new Array(chunk.length);
        rank.forEach(({ position }, order) => {
            sizes[position] = PATTERN_SIZES[order];
        });
        chunk.forEach((tile, position) => {
            sized.push({ tile, size: sizes[position] });
        });
    }
    return sized;
}

export interface BentoPlacement {
    size: TileSize;
    row: number;
    column: number;
    rows: number;
    columns: number;
}

const TILE_AREA: Record<TileSize, number> = { large: 4, wide: 2, small: 1 };

const totalArea = (sizes: readonly TileSize[]) => sizes.reduce((area, size) => area + TILE_AREA[size], 0);

/** Shrinks or widens the last tiles so their total area (plus `offset`) fills whole rows. */
function balanceSizes(sizes: readonly TileSize[], columns: number, offset = 0): TileSize[] {
    const balanced = [...sizes];
    const remainder = (offset + totalArea(balanced)) % columns;
    if (!remainder || columns < 2) return balanced;
    const swap = (from: TileSize, to: TileSize, count: number) => {
        const positions = balanced.flatMap((size, index) => (size === from ? [index] : [])).slice(-count);
        if (positions.length < count) return false;
        for (const position of positions) balanced[position] = to;
        return true;
    };
    const missing = columns - remainder;
    const shrinkFirst = remainder <= missing;
    if (shrinkFirst && !swap('wide', 'small', remainder)) swap('small', 'wide', missing);
    if (!shrinkFirst && !swap('small', 'wide', missing)) swap('wide', 'small', remainder);
    return balanced;
}

/**
 * Places tiles like `grid-auto-flow: dense` on a grid with the given column count and then stretches
 * neighbouring tiles into every remaining gap, so the canvas ends with completely filled rows.
 * The first `cluster` tiles form a closed block in the top left corner; the others flow around it.
 */
export function placeBento(sizes: readonly TileSize[], columns: number, cluster = 0): BentoPlacement[] {
    const clusterWidth = cluster ? Math.min(columns, Math.max(2, Math.ceil(columns / 2))) : 0;
    const clusterSizes = balanceSizes(sizes.slice(0, cluster), clusterWidth);
    const cells: (BentoPlacement | undefined)[][] = [];
    const cell = (row: number, column: number) => cells[row]?.[column];
    const free = (row: number, column: number, rows: number, span: number) => {
        for (let r = row; r < row + rows; r++) {
            for (let c = column; c < column + span; c++) if (cell(r, c)) return false;
        }
        return true;
    };
    const occupy = (tile: BentoPlacement) => {
        for (let r = tile.row; r < tile.row + tile.rows; r++) {
            cells[r] ??= [];
            for (let c = tile.column; c < tile.column + tile.columns; c++) cells[r][c] = tile;
        }
    };

    const place = (size: TileSize, width: number) => {
        const span = Math.min(size === 'small' ? 1 : 2, width);
        const rows = size === 'large' ? 2 : 1;
        let row = 0;
        let column = 0;
        while (!free(row, column, rows, span)) {
            column++;
            if (column + span > width) {
                column = 0;
                row++;
            }
        }
        const tile = { size, row, column, rows, columns: span };
        occupy(tile);
        return tile;
    };

    const stretch = (row: number, column: number, width: number) => {
        const left = cell(row, column - 1);
        if (left && left.column + left.columns === column && free(left.row, column, left.rows, 1)) {
            left.columns++;
            return left;
        }
        const above = cell(row - 1, column);
        if (above && above.row + above.rows === row && free(row, above.column, 1, above.columns)) {
            above.rows++;
            return above;
        }
        const right = column + 1 < width ? cell(row, column + 1) : undefined;
        if (right && right.column === column + 1 && free(right.row, column, right.rows, 1)) {
            right.column--;
            right.columns++;
            return right;
        }
    };
    const fill = (width: number) => {
        for (let row = 0; row < cells.length; row++) {
            for (let column = 0; column < width; column++) {
                if (cell(row, column)) continue;
                const grown = stretch(row, column, width);
                if (grown) occupy(grown);
            }
        }
    };

    // The cluster is placed and closed within its own columns before anything flows around it.
    const placed = clusterSizes.map(size => place(size, clusterWidth));
    fill(clusterWidth);
    const rest = balanceSizes(sizes.slice(cluster), columns, totalArea(clusterSizes) + placed.reduce(
        (extra, tile) => extra + tile.rows * tile.columns - TILE_AREA[tile.size], 0));
    placed.push(...rest.map(size => place(size, columns)));
    fill(columns);
    return placed.map(tile => ({ ...tile, row: tile.row + 1, column: tile.column + 1 }));
}

/** Whether a title fits a theme; "new" depends on the whole library and always matches here (see `categoryItems`). */
export function matchesTheme(item: BaseItemDto, theme: CinemaTheme, media: CinemaMedia) {
    const minutes = (item.RunTimeTicks ?? 0) / TICKS_PER_MINUTE;
    if (theme === 'short') return minutes > 0 && minutes <= SHORT_MINUTES[media];
    if (theme === 'long') return minutes > LONG_MINUTES[media];
    if (theme === 'top') return rating(item) >= TOP_RATING;
    return true;
}

const added = (item: BaseItemDto) => (item.DateCreated ? Date.parse(item.DateCreated) || 0 : 0);

/** Newest additions first. */
export function sortByAdded(items: readonly BaseItemDto[]): BaseItemDto[] {
    return [...items].sort((a, b) => added(b) - added(a) || sortName(a).localeCompare(sortName(b)));
}

export const decadeOf = (item: BaseItemDto) =>
    item.ProductionYear ? Math.floor(item.ProductionYear / 10) * 10 : undefined;

/** Items of the genre, theme, decade or collection. */
export function categoryItems(items: readonly BaseItemDto[], filter: CategoryFilter, media: CinemaMedia): BaseItemDto[] {
    const { genreId, theme, decade, memberIds } = filter;
    const matching = items.filter(item => (!genreId || !!item.GenreItems?.some(genre => genre.Id === genreId))
        && (!theme || matchesTheme(item, theme, media))
        && (!decade || decadeOf(item) === decade)
        && (!memberIds || (!!item.Id && memberIds.has(item.Id))));
    return theme === 'new' ? sortByAdded(matching).slice(0, NEW_LIMIT) : matching;
}

/** One category per release decade, newest first; names come from `label`. */
export function summarizeDecades(items: readonly BaseItemDto[], label: (decade: number) => string, used = new Set<string>()): GenreSummary[] {
    const decades = new Map<number, BaseItemDto[]>();
    for (const item of items) {
        const decade = decadeOf(item);
        if (!decade) continue;
        const list = decades.get(decade);
        if (list) list.push(item);
        else decades.set(decade, [item]);
    }
    return [...decades.entries()]
        .sort(([a], [b]) => b - a)
        .map(([decade, list]) => ({
            kind: 'decade', id: String(decade), name: label(decade), count: list.length, backdrop: pickBackdrop(list, used)
        }));
}

/**
 * One category per collection that has titles in this library, alphabetically. `include` selects the collections,
 * e.g. the ones picked for "Discover". The collection's own backdrop is preferred over the ones of its titles.
 */
export function summarizeCollections(
    items: readonly BaseItemDto[], collections: readonly CinemaCollection[], include: (id: string) => boolean, used = new Set<string>()
): GenreSummary[] {
    const summaries = collections.flatMap(({ item, members }) => {
        if (!item.Id || !include(item.Id)) return [];
        const memberIds = new Set(members.flatMap(member => (member.Id ? [member.Id] : [])));
        const matching = categoryItems(items, { memberIds }, 'movies');
        return matching.length ? [{ item, matching }] : [];
    }).sort((a, b) => (a.item.SortName || a.item.Name || '').localeCompare(b.item.SortName || b.item.Name || ''));
    return summaries.map(({ item, matching }) => {
        const own = hasBackdrop(item) && !used.has(item.Id as string);
        if (own) used.add(item.Id as string);
        return {
            kind: 'collection' as const,
            id: item.Id as string,
            name: item.Name || '',
            count: matching.length,
            backdrop: own ? item : pickBackdrop(matching, used)
        };
    });
}

/** The computed "Discover" themes that have titles, in the given order. */
export function summarizeThemes(
    items: readonly BaseItemDto[], themes: readonly CinemaTheme[], media: CinemaMedia, label: (theme: CinemaTheme) => string,
    used = new Set<string>()
): GenreSummary[] {
    return themes.flatMap(theme => {
        const matching = categoryItems(items, { theme }, media);
        return matching.length ?
            [{ kind: 'theme' as const, id: theme, name: label(theme), count: matching.length, backdrop: pickBackdrop(matching, used) }] :
            [];
    });
}

/** The titles of each person that are part of this library. */
function personTitles(items: readonly BaseItemDto[], people: readonly CinemaPerson[]) {
    const byId = new Map(items.flatMap(item => (item.Id ? [[ item.Id, item ] as const] : [])));
    return people.map(person => ({
        person, titles: person.itemIds.flatMap(id => byId.get(id) ?? [])
    }));
}

/** People with at least `min` titles in this library, the busiest first; `count` is their number of titles. */
export function summarizePeople(
    items: readonly BaseItemDto[], people: readonly CinemaPerson[], min = MIN_PERSON_TITLES, used = new Set<string>()
): GenreSummary[] {
    return personTitles(items, people)
        .filter(({ titles }) => titles.length >= min)
        .sort((a, b) => b.titles.length - a.titles.length || a.person.name.localeCompare(b.person.name))
        .map(({ person, titles }) => ({
            kind: 'person' as const, id: person.id, name: person.name, count: titles.length, backdrop: pickBackdrop(titles, used)
        }));
}

/** One tile per people group of "Discover"; `count` is the number of people in it. */
export function summarizeGroups(
    items: readonly BaseItemDto[], people: Partial<CinemaPeople>, groups: readonly DiscoverGroup[],
    label: (group: DiscoverGroup) => string, used = new Set<string>()
): GenreSummary[] {
    return groups.flatMap(group => {
        const members = summarizePeople(items, people[group] ?? []);
        if (!members.length) return [];
        const titles = personTitles(items, (people[group] ?? []).filter(person => person.id === members[0].id))[0]?.titles ?? [];
        return [{ kind: 'group' as const, id: group, name: label(group), count: members.length, backdrop: pickBackdrop(titles, used) }];
    });
}

export type GenreSections = Record<GenreSection, GenreSummary[]>;

export interface GenreSectionOptions {
    hiddenGenres: ReadonlySet<string>;
    /** Collections hand-picked for "Discover". */
    discover: ReadonlySet<string>;
    /** Collections left out of the "Collections" section. */
    hiddenCollections: ReadonlySet<string>;
    decadeLabel: (decade: number) => string;
    themes?: readonly CinemaTheme[];
    themeLabel?: (theme: CinemaTheme) => string;
    groups?: readonly DiscoverGroup[];
    groupLabel?: (group: DiscoverGroup) => string;
    people?: Partial<CinemaPeople>;
    media?: CinemaMedia;
}

/**
 * The sub categories of every section. Each section is shown on its own, so backdrops only have to be
 * distinct within a section. "Discover" lists the computed themes and people groups before the picked collections.
 */
export function buildGenreSections(
    items: readonly BaseItemDto[],
    collections: readonly CinemaCollection[],
    options: GenreSectionOptions
): GenreSections {
    const { hiddenGenres, discover, hiddenCollections, decadeLabel, themes = [], groups = [], people = {}, media = 'movies' } = options;
    const used = new Set<string>();
    return {
        genres: summarizeGenres(items, new Set(), hiddenGenres),
        decades: summarizeDecades(items, decadeLabel, new Set()),
        collections: summarizeCollections(items, collections, id => !hiddenCollections.has(id), new Set()),
        discover: [
            ...summarizeThemes(items, themes, media, options.themeLabel ?? String, used),
            ...summarizeGroups(items, people, groups, options.groupLabel ?? String, used),
            ...summarizeCollections(items, collections, id => discover.has(id), used)
        ]
    };
}

/**
 * One backdrop per section for the overview: the backdrop of its first category that no earlier section uses,
 * so the large overview tiles never repeat an image while there are alternatives.
 */
export function sectionBackdrops(sections: Partial<GenreSections>, order: readonly GenreSection[]) {
    const used = new Set<string>();
    const picked: Partial<Record<GenreSection, BaseItemDto>> = {};
    for (const section of order) {
        const candidates = (sections[section] ?? []).flatMap(summary => (summary.backdrop ? [summary.backdrop] : []));
        const backdrop = candidates.find(item => !item.Id || !used.has(item.Id)) ?? candidates[0];
        if (backdrop?.Id) used.add(backdrop.Id);
        picked[section] = backdrop;
    }
    return picked;
}

const byName = (a: BaseItemDto, b: BaseItemDto) => sortName(a).localeCompare(sortName(b));
const time = (value?: string | null) => (value ? Date.parse(value) || 0 : 0);
const released = (item: BaseItemDto) => time(item.PremiereDate) || Date.UTC(item.ProductionYear ?? 0, 0);

export function sortByName(items: readonly BaseItemDto[]): BaseItemDto[] {
    return [...items].sort(byName);
}

/** Release order for the parts inside a collection. */
export function sortMembers(items: readonly BaseItemDto[]): BaseItemDto[] {
    return [...items].sort((a, b) => released(a) - released(b) || byName(a, b));
}

/**
 * Assigns every item to at most one enabled collection. Collections need at least two parts,
 * and when an item belongs to several, the smallest (most specific) collection wins,
 * so "Iron Man" beats "Marvel Cinematic Universe".
 */
export function buildCollectionIndex(collections: readonly CinemaCollection[], excluded: ReadonlySet<string>): CollectionIndex {
    const map = new Map<string, CinemaCollection>();
    const byItem = new Map<string, string>();
    const isSmaller = (a: CinemaCollection, b: CinemaCollection) => a.members.length < b.members.length
        || (a.members.length === b.members.length && (a.item.Name || '').localeCompare(b.item.Name || '') < 0);
    for (const collection of collections) {
        const id = collection.item.Id;
        if (!id || excluded.has(id) || collection.members.length < 2) continue;
        map.set(id, collection);
        for (const member of collection.members) {
            if (!member.Id) continue;
            const current = byItem.get(member.Id);
            if (!current || isSmaller(collection, map.get(current)!)) byItem.set(member.Id, id);
        }
    }
    return { collections: map, byItem };
}

/**
 * Replaces all parts of a collection with one stack at the position of its first matching part.
 * `items` must already be filtered and sorted; the stack still carries all of its parts.
 */
export function groupByCollection(items: readonly BaseItemDto[], index?: CollectionIndex): CategoryEntry[] {
    const entries: CategoryEntry[] = [];
    const stacks = new Map<string, Set<string>>();
    for (const item of items) {
        const collectionId = item.Id ? index?.byItem.get(item.Id) : undefined;
        const collection = collectionId ? index?.collections.get(collectionId) : undefined;
        if (!item.Id || !collectionId || !collection) {
            entries.push({ type: 'item', key: item.Id || `item:${entries.length}`, item });
            continue;
        }
        const matched = stacks.get(collectionId);
        if (matched) {
            matched.add(item.Id);
            continue;
        }
        const ids = new Set([item.Id]);
        stacks.set(collectionId, ids);
        entries.push({ type: 'collection', key: `collection:${collectionId}`, collection, matched: ids });
    }
    return entries;
}

export interface CategoryHighlights {
    top?: BaseItemDto;
    recent?: BaseItemDto;
    /** Candidates for the random pick, excluding the other highlights. */
    random: BaseItemDto[];
}

export function pickHighlights(items: readonly BaseItemDto[]): CategoryHighlights {
    let recent: BaseItemDto | undefined;
    for (const item of items) {
        const played = time(item.UserData?.LastPlayedDate);
        if (played && (!recent || played > time(recent.UserData?.LastPlayedDate))) recent = item;
    }
    // A started but unfinished title is both unplayed and recent; it only shows up once.
    const unplayed = items.filter(item => !isPlayed(item) && item !== recent);
    let top: BaseItemDto | undefined;
    for (const item of unplayed) {
        if (!top || rating(item) > rating(top) || (rating(item) === rating(top) && hasBackdrop(item) && !hasBackdrop(top))) {
            top = item;
        }
    }
    const random = (unplayed.length ? unplayed : items).filter(item => item !== top && item !== recent);
    return { top, recent, random };
}
