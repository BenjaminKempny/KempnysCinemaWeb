import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { describe, expect, it } from 'vitest';

import {
    arrangeBento,
    buildCollectionIndex,
    categoryItems,
    type CinemaCollection,
    groupByCollection,
    pickBackdrop,
    pickHighlights,
    placeBento,
    sizeCluster,
    rankCategories,
    sortByName,
    sortMembers,
    summarizeCollectionGenres,
    summarizeDecades,
    summarizeGenres
} from './grouping';

const genre = (id: string) => ({ Id: id, Name: id.toUpperCase() });
const movie = (id: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({ Id: id, Name: id, ...extra });
const collection = (id: string, members: BaseItemDto[]): CinemaCollection => ({ item: { Id: id, Name: id }, members });

describe('genre summaries', () => {
    it('counts titles per genre, largest first, and avoids repeating a backdrop', () => {
        const items = [
            movie('a', { GenreItems: [genre('action'), genre('drama')], CommunityRating: 9, BackdropImageTags: ['x'] }),
            movie('b', { GenreItems: [genre('action')], CommunityRating: 7, BackdropImageTags: ['x'], UserData: { Key: '', Played: true } }),
            movie('c', { GenreItems: [genre('drama')], CommunityRating: 5, BackdropImageTags: ['x'] })
        ];
        const genres = summarizeGenres(items);
        expect(genres.map(entry => [entry.id, entry.count, entry.backdrop?.Id])).toEqual([
            ['action', 2, 'a'],
            ['drama', 2, 'c']
        ]);
    });

    it('skips hidden genres without spending their backdrops', () => {
        const items = [
            movie('a', { GenreItems: [ genre('action'), genre('drama') ], BackdropImageTags: ['x'] }),
            movie('b', { GenreItems: [genre('drama')], BackdropImageTags: ['x'] })
        ];
        expect(summarizeGenres(items, new Set(), new Set(['action'])).map(entry => [ entry.id, entry.backdrop?.Id ]))
            .toEqual([['drama', 'a']]);
    });

    it('reuses a backdrop only when nothing else is available', () => {
        const used = new Set(['a']);
        expect(pickBackdrop([movie('a', { BackdropImageTags: ['x'] }), movie('b')], used)?.Id).toBe('a');
    });

    it('keeps the ranking per chunk while rotating where the large and wide tiles sit', () => {
        const ranked = Array.from({ length: 12 }, (_, index) => `g${index}`);
        expect(arrangeBento(ranked, ['short', 'top']).map(({ tile, size }) => `${tile}:${size[0]}`)).toEqual([
            'g0:l', 'g1:s', 'g2:s', 'short:w', 'top:w', 'g3:s', 'g4:s',
            'g8:s', 'g9:s', 'g5:l', 'g6:w', 'g10:s', 'g11:s', 'g7:w'
        ]);
    });

    it('fills partial patterns with the remaining tiles', () => {
        expect(arrangeBento(['a', 'b', 'c'])).toEqual([
            { tile: 'a', size: 'large' }, { tile: 'b', size: 'wide' }, { tile: 'c', size: 'wide' }
        ]);
        expect(arrangeBento([])).toEqual([]);
    });
});

describe('bento placement', () => {
    const coverage = (sizes: Parameters<typeof placeBento>[0], columns: number, cluster = 0) => {
        const placements = placeBento(sizes, columns, cluster);
        const rows = Math.max(...placements.map(({ row, rows: span }) => row + span - 1));
        const cells = new Set<string>();
        for (const tile of placements) {
            for (let row = tile.row; row < tile.row + tile.rows; row++) {
                for (let column = tile.column; column < tile.column + tile.columns; column++) {
                    expect(cells.has(`${row}:${column}`)).toBe(false);
                    expect(column).toBeLessThanOrEqual(columns);
                    cells.add(`${row}:${column}`);
                }
            }
        }
        return { filled: cells.size, capacity: rows * columns, placements };
    };

    it('fills every row completely for any tile count and column count', () => {
        for (let count = 1; count <= 30; count++) {
            const sizes = arrangeBento(Array.from({ length: count }, (_, index) => index)).map(({ size }) => size);
            for (const columns of [ 2, 3, 4, 5, 6, 7 ]) {
                const { filled, capacity } = coverage(sizes, columns);
                expect(filled, `${count} tiles on ${columns} columns`).toBe(capacity);
            }
        }
    });

    it('keeps a cluster as a closed block in the top left corner', () => {
        for (const count of [ 1, 2, 3, 5, 8, 11 ]) {
            const cluster = sizeCluster(Array.from({ length: count }, (_, index) => ({ count: (index * 7) % 5 }))).map(({ size }) => size);
            const rest = arrangeBento(Array.from({ length: 14 }, (_, index) => index)).map(({ size }) => size);
            for (const columns of [ 2, 4, 5, 6 ]) {
                const { filled, capacity, placements } = coverage([ ...cluster, ...rest ], columns, count);
                expect(filled, `${count} decades on ${columns} columns`).toBe(capacity);
                const block = placements.slice(0, count);
                const width = Math.max(2, Math.ceil(columns / 2));
                const height = Math.max(...block.map(({ row, rows }) => row + rows - 1));
                expect(block.every(({ column, columns: span }) => column + span - 1 <= width)).toBe(true);
                expect(block.reduce((area, { rows, columns: span }) => area + rows * span, 0)).toBe(Math.min(width, columns) * height);
            }
        }
    });

    it('sizes a cluster by count without reordering it', () => {
        expect(sizeCluster([ { count: 3 }, { count: 9 }, { count: 1 }, { count: 5 }, { count: 4 } ]).map(({ size }) => size))
            .toEqual([ 'small', 'large', 'small', 'wide', 'wide' ]);
    });

    it('balances the last tile sizes before stretching tiles', () => {
        const { placements } = coverage([ 'large', 'small', 'small', 'wide', 'small' ], 4);
        expect(placements.map(({ size }) => size)).toEqual([ 'large', 'small', 'small', 'small', 'small' ]);
        expect(placements.every(({ rows, columns, size }) => rows * columns === { large: 4, wide: 2, small: 1 }[size])).toBe(true);
    });
});

describe('decade and collection categories', () => {
    const items = [
        movie('a', { ProductionYear: 2003 }),
        movie('b', { ProductionYear: 2009 }),
        movie('c', { ProductionYear: 1994 }),
        movie('d')
    ];

    it('builds one category per decade, newest first, and filters by it', () => {
        expect(summarizeDecades(items, decade => `${decade}s`).map(entry => [entry.kind, entry.id, entry.name, entry.count])).toEqual([
            ['decade', '2000', '2000s', 2],
            ['decade', '1990', '1990s', 1]
        ]);
        expect(categoryItems(items, { decade: 2000 }, 'movies').map(item => item.Id)).toEqual(['a', 'b']);
    });

    it('turns only selected collections into categories with their titles from this library', () => {
        const collections = [
            collection('noughties', [movie('a'), movie('b'), movie('elsewhere')]),
            collection('other', [movie('c'), movie('d')]),
            collection('empty', [movie('elsewhere')])
        ];
        const summaries = summarizeCollectionGenres(items, collections, new Set(['noughties', 'empty']));
        expect(summaries.map(entry => [entry.kind, entry.id, entry.count])).toEqual([['collection', 'noughties', 2]]);
        expect(categoryItems(items, { memberIds: new Set(['b', 'c']) }, 'movies').map(item => item.Id)).toEqual(['b', 'c']);
    });

    it('ranks genres, decades and collections together by size', () => {
        const entry = (kind: 'genre' | 'decade' | 'collection', id: string, count: number) => ({ kind, id, name: id, count });
        expect(rankCategories([entry('genre', 'drama', 3)], [entry('decade', '2000', 5)], [entry('collection', 'set', 4)])
            .map(category => category.id)).toEqual(['2000', 'set', 'drama']);
    });
});

describe('category filters', () => {
    it('selects themes by runtime and rating per media type', () => {
        const items = [
            movie('short', { RunTimeTicks: 85 * 600_000_000 }),
            movie('long', { RunTimeTicks: 140 * 600_000_000, CommunityRating: 8 })
        ];
        expect(categoryItems(items, { theme: 'short' }, 'movies').map(item => item.Id)).toEqual(['short']);
        expect(categoryItems(items, { theme: 'short' }, 'series')).toEqual([]);
        expect(categoryItems(items, { theme: 'top' }, 'movies').map(item => item.Id)).toEqual(['long']);
    });

    it('sorts by name and collection parts by release, falling back to the production year', () => {
        const items = [movie('b', { PremiereDate: '2010-05-01T00:00:00Z' }), movie('a', { ProductionYear: 2001 })];
        expect(sortByName(items).map(item => item.Id)).toEqual(['a', 'b']);
        expect(sortMembers([...items].reverse()).map(item => item.Id)).toEqual(['a', 'b']);
    });
});

describe('collection grouping', () => {
    const one = movie('lotr1');
    const two = movie('lotr2');
    const three = movie('lotr3');
    const lotr = collection('lotr', [one, two, three]);

    it('shows a collection once, at the position of its first matching part, with all parts', () => {
        const index = buildCollectionIndex([lotr], new Set());
        const entries = groupByCollection([movie('alien'), two, movie('brazil'), one], index);
        expect(entries.map(entry => entry.key)).toEqual(['alien', 'collection:lotr', 'brazil']);
        const stack = entries[1];
        expect(stack.type === 'collection' && [...stack.matched]).toEqual(['lotr2', 'lotr1']);
        expect(stack.type === 'collection' && stack.collection.members).toHaveLength(3);
    });

    it('prefers the smallest collection and ignores excluded or single part collections', () => {
        const universe = collection('universe', [one, two, three, movie('hobbit')]);
        const solo = collection('solo', [movie('alien')]);
        expect(buildCollectionIndex([universe, lotr, solo], new Set()).byItem.get('lotr1')).toBe('lotr');
        expect(buildCollectionIndex([universe, lotr], new Set(['lotr'])).byItem.get('lotr1')).toBe('universe');
        expect(buildCollectionIndex([solo], new Set()).byItem.has('alien')).toBe(false);
    });

    it('keeps titles separate without an index', () => {
        expect(groupByCollection([one, two]).map(entry => entry.type)).toEqual(['item', 'item']);
    });
});

describe('category highlights', () => {
    it('picks the best unwatched title, the last watched one and distinct random candidates', () => {
        const items = [
            movie('top', { CommunityRating: 9 }),
            movie('seen', { CommunityRating: 9.5, UserData: { Key: '', Played: true, LastPlayedDate: '2024-01-02T00:00:00Z' } }),
            movie('other', { CommunityRating: 6 })
        ];
        const { top, recent, random } = pickHighlights(items);
        expect([top?.Id, recent?.Id, random.map(item => item.Id)]).toEqual(['top', 'seen', ['other']]);
    });
});
