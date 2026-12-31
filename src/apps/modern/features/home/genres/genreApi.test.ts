import { PersonKind } from '@jellyfin/sdk/lib/generated-client/models/person-kind';
import { describe, expect, it, vi } from 'vitest';

import { collectPeople, fetchAllItems, parseExcluded } from './genreApi';

vi.mock('hooks/useApi', () => ({ useApi: vi.fn() }));
vi.mock('scripts/settings/userSettings', () => ({ get: vi.fn(), set: vi.fn(), currentSettings: {} }));

const page = (start: number, length: number, total?: number) => ({
    Items: Array.from({ length }, (_, index) => ({ Id: String(start + index) })),
    TotalRecordCount: total
});

describe('fetchAllItems', () => {
    it('loads the remaining pages once the total is known', async () => {
        const fetchPage = vi.fn((start: number) => Promise.resolve(page(start, Math.min(2, 5 - start), 5)));
        const items = await fetchAllItems(fetchPage, 2);
        expect(items.map(item => item.Id)).toEqual(['0', '1', '2', '3', '4']);
        expect(fetchPage.mock.calls.map(call => call[0])).toEqual([0, 2, 4]);
    });

    it('pages sequentially when the server reports no total', async () => {
        const fetchPage = vi.fn((start: number) => Promise.resolve(page(start, start < 4 ? 2 : 1)));
        expect(await fetchAllItems(fetchPage, 2)).toHaveLength(5);
    });
});

describe('parseExcluded', () => {
    it('ignores invalid stored values', () => {
        expect(parseExcluded('["a",1,"b"]')).toEqual(['a', 'b']);
        expect(parseExcluded('nope')).toEqual([]);
        expect(parseExcluded(null)).toEqual([]);
    });
});

describe('collectPeople', () => {
    it('groups directors and leading actors of every title', () => {
        const cast = Array.from({ length: 14 }, (_, index) => ({ Id: `actor${index}`, Name: `Actor ${index}`, Type: PersonKind.Actor }));
        const people = collectPeople([
            { Id: 'a', People: [{ Id: 'dir', Name: 'Director', Type: PersonKind.Director }, ...cast, { Id: 'w', Name: 'Writer', Type: PersonKind.Writer }] },
            { Id: 'b', People: [{ Id: 'dir', Name: 'Director', Type: PersonKind.Director }] }
        ]);
        expect(people.directors).toEqual([{ id: 'dir', name: 'Director', itemIds: [ 'a', 'b' ] }]);
        expect(people.actors.map(actor => actor.id)).toEqual(cast.slice(0, 12).map(actor => actor.Id));
    });
});
