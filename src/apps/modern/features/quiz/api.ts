import type { Api } from '@jellyfin/sdk/lib/api';
import type { LibraryApiGetItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import { CollectionType } from '@jellyfin/sdk/lib/generated-client/models/collection-type';
import { ImageType } from '@jellyfin/sdk/lib/generated-client/models/image-type';
import { ItemFields } from '@jellyfin/sdk/lib/generated-client/models/item-fields';
import { ItemSortBy } from '@jellyfin/sdk/lib/generated-client/models/item-sort-by';
import { SortOrder } from '@jellyfin/sdk/lib/generated-client/models/sort-order';
import { getGenreApi } from '@jellyfin/sdk/lib/utils/api/genre-api';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { queryOptions } from '@tanstack/react-query';

import { fetchAllItems, INDEX_PAGE_SIZE } from '../home/genres/genreApi';
import type { MovieFetcher, MovieQuery } from './recommendation';

export const QUIZ_MOVIE_LIMIT = 300;
const TEN_MINUTES = 10 * 60 * 1000;

/** Exactly one movie library scopes every request; otherwise the quiz searches all accessible libraries. */
export function getQuizParentId(views: readonly BaseItemDto[]) {
    const movieLibraries = views.filter(view => view.Id && view.CollectionType === CollectionType.Movies);
    return movieLibraries.length === 1 ? movieLibraries[0].Id ?? undefined : undefined;
}

export function getQuizGenresQuery(api: Api | undefined, userId: string | undefined, parentId: string | undefined, enabled = true) {
    return queryOptions({
        queryKey: ['MovieQuiz', api?.basePath, userId, 'Genres', parentId ?? null],
        queryFn: async ({ signal }): Promise<string[]> => {
            if (!api || !userId) throw new Error('A server and user are required.');
            const genreApi = getGenreApi(api);
            const genres = await fetchAllItems(async startIndex => (await genreApi.getGenres({
                userId,
                parentId,
                includeItemTypes: [BaseItemKind.Movie],
                sortBy: [ItemSortBy.SortName],
                sortOrder: [SortOrder.Ascending],
                enableImages: false,
                enableTotalRecordCount: true,
                startIndex,
                limit: INDEX_PAGE_SIZE
            }, { signal })).data);
            const names = genres.map(genre => genre.Name?.trim()).filter((name): name is string => !!name);
            return [...new Set(names)];
        },
        enabled: enabled && !!api && !!userId,
        staleTime: TEN_MINUTES,
        refetchOnWindowFocus: false
    });
}

export function quizMovieParams(userId: string, parentId: string | undefined, query: MovieQuery): LibraryApiGetItemsRequest {
    return {
        userId,
        parentId,
        includeItemTypes: [BaseItemKind.Movie],
        recursive: true,
        collapseBoxSetItems: false,
        sortBy: [ItemSortBy.Random],
        limit: QUIZ_MOVIE_LIMIT,
        genres: query.genres?.length ? query.genres : undefined,
        years: query.years?.length ? query.years : undefined,
        maxOfficialRating: query.maxOfficialRating,
        // Kids only see titles the server can verify against the age limit.
        hasParentalRating: query.maxOfficialRating ? true : undefined,
        fields: [ItemFields.Overview, ItemFields.Genres],
        enableUserData: true,
        enableImages: true,
        enableImageTypes: [ImageType.Primary, ImageType.Backdrop],
        imageTypeLimit: 1,
        enableTotalRecordCount: false
    };
}

export function createQuizMovieFetcher(api: Api | undefined, userId: string | undefined, parentId: string | undefined): MovieFetcher {
    return async (query, signal) => {
        if (!api || !userId) throw new Error('A server and user are required.');
        const response = await getLibraryApi(api).getItems(quizMovieParams(userId, parentId, query), { signal });
        return response.data.Items ?? [];
    };
}
