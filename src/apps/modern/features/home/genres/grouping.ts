import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import type { CinemaMedia, CinemaTheme } from '../navigation';

export type { CinemaTheme } from '../navigation';
export type TileSize = 'large' | 'wide' | 'small';

/** Genres from the metadata, release decades, or collections the user promoted to a genre. */
export type CategoryKind = 'genre' | 'decade' | 'collection';

export interface GenreSummary {
    kind: CategoryKind;
    id: string;
    name: string;
    count: number;
    /** Highest rated title with a (usually text free) backdrop. */
    backdrop?: BaseItemDto;
}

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

/** Genres of the library, largest first, each with a distinct backdrop where possible. */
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
 * Rotating 7-tile patterns (1 large, 2 wide, 4 small). With dense grid flow they put
 * the large tile on the left, the right and in the middle in turn instead of shrinking top to bottom.
 */
const BENTO_PATTERNS: readonly TilePattern[] = [
    [ 'large', 'small', 'small', 'wide', 'wide', 'small', 'small' ],
    [ 'small', 'small', 'large', 'wide', 'small', 'small', 'wide' ],
    [ 'wide', 'small', 'small', 'large', 'small', 'small', 'wide' ]
];

const PATTERN_LENGTH = BENTO_PATTERNS[0].length;

/**
 * Lays ranked tiles out chunk by chunk, so categories with few titles stay at the bottom. In every chunk
 * the largest category becomes the large tile and the next two the wide ones. Extra tiles (themes) are
 * always wide and take the wide slots of the first chunks.
 */
export function arrangeBento<T>(ranked: readonly T[], wide: readonly T[] = []): { tile: T; size: TileSize }[] {
    const rest = [...ranked];
    const extras = [...wide];
    const arranged: { tile: T; size: TileSize }[] = [];
    const fallback: TileSize[] = [ 'small', 'wide', 'large' ];
    let chunk = 0;
    while (rest.length || extras.length) {
        const extraCount = Math.min(2, extras.length);
        const tiles = rest.splice(0, PATTERN_LENGTH - extraCount);
        const queues: Record<TileSize, T[]> = {
            large: tiles.slice(0, 1),
            wide: [ ...extras.splice(0, extraCount), ...tiles.slice(1, 3 - extraCount) ],
            small: tiles.slice(3 - extraCount)
        };
        for (const slot of BENTO_PATTERNS[chunk % BENTO_PATTERNS.length]) {
            const size = queues[slot].length ? slot : fallback.find(other => queues[other].length);
            if (!size) break;
            arranged.push({ tile: queues[size].shift() as T, size });
        }
        chunk++;
    }
    return arranged;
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

/**
 * Keeps the order of a cluster (e.g. decades) and sizes it by count instead:
 * the biggest member becomes large, the next two wide, the rest small.
 */
export function sizeCluster<T extends { count: number }>(tiles: readonly T[]): { tile: T; size: TileSize }[] {
    const rank = [...tiles].sort((a, b) => b.count - a.count);
    return tiles.map(tile => {
        const position = rank.indexOf(tile);
        let size: TileSize = 'small';
        if (position === 0 && tiles.length > 2) size = 'large';
        else if (position < 3) size = 'wide';
        return { tile, size };
    });
}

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

export function matchesTheme(item: BaseItemDto, theme: CinemaTheme, media: CinemaMedia) {
    if (theme === 'short') {
        return !!item.RunTimeTicks && item.RunTimeTicks / TICKS_PER_MINUTE <= SHORT_MINUTES[media];
    }
    return rating(item) >= TOP_RATING;
}

export const decadeOf = (item: BaseItemDto) =>
    item.ProductionYear ? Math.floor(item.ProductionYear / 10) * 10 : undefined;

/** Items of the genre, theme, decade or collection. */
export function categoryItems(items: readonly BaseItemDto[], filter: CategoryFilter, media: CinemaMedia): BaseItemDto[] {
    const { genreId, theme, decade, memberIds } = filter;
    return items.filter(item => (!genreId || !!item.GenreItems?.some(genre => genre.Id === genreId))
        && (!theme || matchesTheme(item, theme, media))
        && (!decade || decadeOf(item) === decade)
        && (!memberIds || (!!item.Id && memberIds.has(item.Id))));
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

/** Library titles of the collections the user promoted to genres; empty collections are skipped. */
export function summarizeCollectionGenres(
    items: readonly BaseItemDto[], collections: readonly CinemaCollection[], selected: ReadonlySet<string>, used = new Set<string>()
): GenreSummary[] {
    return collections.flatMap(({ item, members }) => {
        if (!item.Id || !selected.has(item.Id)) return [];
        const memberIds = new Set(members.flatMap(member => (member.Id ? [member.Id] : [])));
        const matching = categoryItems(items, { memberIds }, 'movies');
        return matching.length ?
            [{ kind: 'collection' as const, id: item.Id, name: item.Name || '', count: matching.length, backdrop: pickBackdrop(matching, used) }] :
            [];
    });
}

/** Ranks all categories by size so the bento patterns can spread the big ones. */
export const rankCategories = (...groups: readonly GenreSummary[][]) =>
    groups.flat().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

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
    const unplayed = items.filter(item => !isPlayed(item));
    let top: BaseItemDto | undefined;
    for (const item of unplayed) {
        if (!top || rating(item) > rating(top) || (rating(item) === rating(top) && hasBackdrop(item) && !hasBackdrop(top))) {
            top = item;
        }
    }
    let recent: BaseItemDto | undefined;
    for (const item of items) {
        const played = time(item.UserData?.LastPlayedDate);
        if (played && (!recent || played > time(recent.UserData?.LastPlayedDate))) recent = item;
    }
    const random = (unplayed.length ? unplayed : items).filter(item => item !== top && item !== recent);
    return { top, recent, random };
}
