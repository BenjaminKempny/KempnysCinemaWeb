import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import { CollectionType } from '@jellyfin/sdk/lib/generated-client/models/collection-type';
import { ItemSortBy } from '@jellyfin/sdk/lib/generated-client/models/item-sort-by';
import { Api } from '@jellyfin/sdk/lib/api';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { getQuizGenresQuery, getQuizParentId, quizMovieParams } from './api';

const getGenres = vi.hoisted(() => vi.fn());
vi.mock('@jellyfin/sdk/lib/utils/api/genre-api', () => ({ getGenreApi: () => ({ getGenres }) }));
vi.mock('hooks/useApi', () => ({ useApi: vi.fn() }));
vi.mock('scripts/settings/userSettings', () => ({ get: vi.fn(), set: vi.fn(), currentSettings: {} }));

const view = (Id: string, type?: CollectionType): BaseItemDto => ({ Id, CollectionType: type });

describe('quiz Jellyfin requests', () => {
    it('scopes to the only movie library and searches everywhere otherwise', () => {
        expect(getQuizParentId([view('movies', CollectionType.Movies), view('shows', CollectionType.Tvshows)])).toBe('movies');
        expect(getQuizParentId([view('a', CollectionType.Movies), view('b', CollectionType.Movies)])).toBeUndefined();
        expect(getQuizParentId([view('shows', CollectionType.Tvshows)])).toBeUndefined();
    });

    it('requests random movies with the selected filters', () => {
        const params = quizMovieParams('user', 'library', { genres: ['Action', 'Drama'], years: [1999] });
        expect(params).toMatchObject({
            userId: 'user',
            parentId: 'library',
            includeItemTypes: [BaseItemKind.Movie],
            recursive: true,
            collapseBoxSetItems: false,
            sortBy: [ItemSortBy.Random],
            limit: 300,
            genres: ['Action', 'Drama'],
            years: [1999],
            enableUserData: true,
            enableTotalRecordCount: false,
            imageTypeLimit: 1
        });
        expect(params.maxOfficialRating).toBeUndefined();
        expect(params.hasParentalRating).toBeUndefined();
    });

    it('applies the age limit for children', () => {
        expect(quizMovieParams('user', undefined, { maxOfficialRating: 'PG' })).toMatchObject({
            maxOfficialRating: 'PG', hasParentalRating: true, genres: undefined, years: undefined
        });
    });

    it('loads the unique movie genres of the library', async () => {
        getGenres.mockResolvedValue({ data: { Items: [{ Name: 'Action' }, { Name: ' Action ' }, { Name: '' }, { Name: 'Drama' }], TotalRecordCount: 4 } });
        const api = new Api('https://cinema.example', { name: 'test', version: '1' }, { name: 'test', id: 'test' });
        const genres = await new QueryClient().fetchQuery(getQuizGenresQuery(api, 'user', 'library'));
        expect(genres).toEqual(['Action', 'Drama']);
        expect(getGenres).toHaveBeenCalledWith(expect.objectContaining({
            userId: 'user', parentId: 'library', includeItemTypes: [BaseItemKind.Movie]
        }), expect.anything());
    });
});
