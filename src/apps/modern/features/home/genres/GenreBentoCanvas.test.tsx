import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import GenreBentoCanvas from './GenreBentoCanvas';
import type { CinemaCollection, CinemaPeople } from './grouping';

const mocks = vi.hoisted(() => ({
    visible: { genres: true, decades: true, collections: true, discover: true },
    discover: new Set<string>(),
    hidden: new Set<string>(),
    autos: { short: false, long: false, top: false, new: false, directors: false, actors: false },
    people: { directors: [], actors: [] } as CinemaPeople
}));

const HOUR = 36_000_000_000;
const movie = (id: string, genre: string, year: number): BaseItemDto => ({
    Id: id, Name: id, ProductionYear: year, GenreItems: [{ Id: genre, Name: genre }], RunTimeTicks: 2.5 * HOUR
});
const ITEMS = [ movie('a', 'Action', 2012), movie('b', 'Action', 1995), movie('c', 'Drama', 2021), movie('d', 'Drama', 2003) ];
const COLLECTIONS: CinemaCollection[] = [
    { item: { Id: 'bond', Name: 'James Bond' }, members: [{ Id: 'a' }, { Id: 'b' }] },
    { item: { Id: 'nolan', Name: 'Christopher Nolan' }, members: [{ Id: 'c' }] }
];

vi.mock('lib/globalize', () => ({ default: { translate: (key: string, ...args: string[]) => [ key, ...args ].join(':') } }));
vi.mock('components/focusManager', () => ({ default: { focus: vi.fn() } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('scripts/inputManager', () => ({ default: { on: vi.fn(), off: vi.fn() } }));
vi.mock('../MediaCard', () => ({ RequestState: () => <div data-testid='request-state' />, useArtwork: () => undefined }));
vi.mock('./genreApi', () => ({
    useCinemaLibraryIndex: () => ({ isSuccess: true, isError: false, data: ITEMS, refetch: vi.fn() }),
    useCinemaCollectionIndex: () => ({ query: { isSuccess: true, isError: false, data: COLLECTIONS } }),
    usePrefetchCollectionIndex: () => vi.fn(),
    useGenreSections: () => mocks.visible,
    useCollectionRoles: () => ({ excluded: new Set<string>(), hidden: mocks.hidden, discover: mocks.discover }),
    useDiscoverAutos: () => mocks.autos,
    useCinemaPeople: (_scope: unknown, enabled: boolean) => ({ isSuccess: enabled, isError: false, data: enabled ? mocks.people : undefined }),
    useHiddenGenres: () => new Set<string>()
}));

describe('genre explorer', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        mocks.visible = { genres: true, decades: true, collections: true, discover: true };
        mocks.discover = new Set([ 'nolan' ]);
        mocks.hidden = new Set([ 'nolan' ]);
        mocks.autos = { short: false, long: false, top: false, new: false, directors: false, actors: false };
        container = document.createElement('div');
        document.body.append(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    const render = (section: 'genres' | 'decades' | 'collections' | 'discover' | null = null, group?: 'directors' | 'actors') => act(() => root.render(
        <MemoryRouter><GenreBentoCanvas scope={{ media: 'movies', libraryId: 'lib' }} section={section} group={group} /></MemoryRouter>
    ));
    const titles = (selector: string) => [...container.querySelectorAll(`${selector} .bentoTileTitle`)].map(title => title.textContent);

    it('shows the visible sections as overview tiles with their sub category counts', () => {
        mocks.visible = { ...mocks.visible, decades: false };
        render();
        expect(titles('.genreMain')).toEqual([ 'CinemaSectionGenres', 'CinemaSectionCollections', 'CinemaSectionDiscover' ]);
        expect(container.querySelector('.genreMain')?.getAttribute('data-count')).toBe('3');
        expect(container.querySelector('[data-section="genres"] .bentoTileMeta')?.textContent).toBe('CinemaGenreCount:2');
        expect(container.querySelector('.genreSectionGrid')).toBeNull();
    });

    it('hides empty sections', () => {
        mocks.discover = new Set();
        render();
        expect(container.querySelector('[data-section="discover"]')).toBeNull();
    });

    it('lists the sub categories of the opened section and keeps discover collections out of the regular ones', () => {
        render('decades');
        expect(container.querySelector<HTMLElement>('.genreMain')?.hidden).toBe(true);
        expect(container.querySelector('.genreHeading')?.textContent).toBe('CinemaSectionDecades');
        expect(titles('.genreSectionGrid')).toEqual([
            'CinemaDecadeLabel:2020', 'CinemaDecadeLabel:2010', 'CinemaDecadeLabel:2000', 'CinemaDecadeLabel:1990'
        ]);

        render('collections');
        expect(titles('.genreSectionGrid')).toEqual(['James Bond']);
        expect(container.querySelector('.genreSectionGrid a')?.getAttribute('href')).toContain('section=collections');

        render('discover');
        expect(titles('.genreSectionGrid')).toEqual(['Christopher Nolan']);
    });

    it('shows a collection in both sections when it is not hidden from the regular ones', () => {
        mocks.hidden = new Set();
        render('collections');
        expect(titles('.genreSectionGrid')).toEqual([ 'Christopher Nolan', 'James Bond' ]);
    });

    it('puts the computed categories and people groups first in discover and opens a group as its own level', () => {
        mocks.autos = { ...mocks.autos, long: true, short: true, directors: true };
        mocks.people = {
            directors: [
                { id: 'nolan-p', name: 'Christopher Nolan', itemIds: [ 'a', 'b', 'c', 'd' ] },
                { id: 'other', name: 'Someone', itemIds: [ 'a', 'b' ] }
            ],
            actors: []
        };
        render('discover');
        // Nothing is short, so only "long" shows up; the people group counts its people instead of titles.
        expect(titles('.genreSectionGrid')).toEqual([ 'CinemaThemeLongMovies', 'CinemaGroupDirectors', 'Christopher Nolan' ]);
        const group = container.querySelector('.genreSectionGrid a[href*="group=directors"]');
        expect(group?.querySelector('.bentoTileMeta')?.textContent).toBe('CinemaDirectorCountOne:1');

        render('discover', 'directors');
        expect(container.querySelector('.genreHeading')?.textContent).toBe('CinemaGroupDirectors');
        expect(titles('.genreSectionGrid')).toEqual(['Christopher Nolan']);
        const href = container.querySelector('.genreSectionGrid a')?.getAttribute('href') ?? '';
        expect(href).toContain('group=directors');
        expect(href).toContain('person=nolan-p');
    });
});
