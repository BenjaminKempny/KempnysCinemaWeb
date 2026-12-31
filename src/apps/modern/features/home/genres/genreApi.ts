import type { Api } from '@jellyfin/sdk/lib/api';
import type { LibraryApiGetItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto-query-result';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import { ImageType } from '@jellyfin/sdk/lib/generated-client/models/image-type';
import { ItemFields } from '@jellyfin/sdk/lib/generated-client/models/item-fields';
import { ItemSortBy } from '@jellyfin/sdk/lib/generated-client/models/item-sort-by';
import { SortOrder } from '@jellyfin/sdk/lib/generated-client/models/sort-order';
import { getGenreApi } from '@jellyfin/sdk/lib/utils/api/genre-api';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { useApi } from 'hooks/useApi';
import * as userSettings from 'scripts/settings/userSettings';

import { canFetch, cinemaKey } from '../api';
import { CINEMA_THEMES, DISCOVER_GROUPS, type CinemaTheme, type DiscoverGroup, type GenreSection } from '../navigation';
import { useUserSetting } from '../settings';
import { type CinemaScope, cinemaItemParams, requireCinemaApi } from '../utils';
import { buildCollectionIndex, type CinemaCollection, type CinemaPeople, type CinemaPerson, sortMembers } from './grouping';

const TEN_MINUTES = 10 * 60 * 1000;
const THIRTY_MINUTES = 30 * 60 * 1000;
export const INDEX_PAGE_SIZE = 500;
const MEMBER_LIMIT = 300;
const PARALLEL_REQUESTS = 4;

/** Only what tiles, filters, sorting and grouping need; overviews are loaded on the details page. */
const INDEX_FIELDS = [ItemFields.Genres, ItemFields.DateCreated, ItemFields.SortName];
const INDEX_IMAGES = [ImageType.Primary, ImageType.Backdrop];

async function mapLimit<T, R>(values: readonly T[], limit: number, map: (value: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(values.length);
    let next = 0;
    const worker = async () => {
        while (next < values.length) {
            const index = next++;
            results[index] = await map(values[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
    return results;
}

/** Loads every page of a query, fetching the remaining pages in parallel once the total is known. */
export async function fetchAllItems(
    fetchPage: (startIndex: number) => Promise<BaseItemDtoQueryResult>,
    pageSize = INDEX_PAGE_SIZE
): Promise<BaseItemDto[]> {
    const first = await fetchPage(0);
    const items = [...(first.Items ?? [])];
    if (items.length < pageSize) return items;
    const total = first.TotalRecordCount ?? 0;
    if (total <= items.length) {
        // The server did not report a total: page sequentially until a short page arrives.
        for (let offset = items.length; ; offset += pageSize) {
            const page = (await fetchPage(offset)).Items ?? [];
            items.push(...page);
            if (page.length < pageSize) return items;
        }
    }
    const offsets: number[] = [];
    for (let offset = pageSize; offset < total; offset += pageSize) offsets.push(offset);
    const pages = await mapLimit(offsets, PARALLEL_REQUESTS, fetchPage);
    for (const page of pages) items.push(...(page.Items ?? []));
    return items;
}

function indexParams(scope: CinemaScope, userId: string | undefined, options: LibraryApiGetItemsRequest = {}) {
    return cinemaItemParams(scope, userId, {
        fields: INDEX_FIELDS,
        enableImageTypes: INDEX_IMAGES,
        enableTotalRecordCount: true,
        limit: INDEX_PAGE_SIZE,
        ...options
    });
}

/** One lean, cached snapshot of the library that powers tiles, counts, filters and grouping. */
export function getCinemaLibraryIndexQuery(api: Api | undefined, userId: string | undefined, scope: CinemaScope) {
    const params = indexParams(scope, userId);
    return queryOptions({
        queryKey: [...cinemaKey(api, userId), 'LibraryIndex', scope, params],
        queryFn: ({ signal }): Promise<BaseItemDto[]> => {
            const libraryApi = getLibraryApi(requireCinemaApi(api, userId, scope));
            return fetchAllItems(async startIndex => (await libraryApi.getItems({ ...params, startIndex }, { signal })).data);
        },
        enabled: canFetch(api, userId, scope),
        staleTime: TEN_MINUTES,
        gcTime: THIRTY_MINUTES,
        refetchOnWindowFocus: false
    });
}

export function useCinemaLibraryIndex(scope: CinemaScope) {
    const { api, user } = useApi();
    return useQuery(getCinemaLibraryIndexQuery(api, user?.Id, scope));
}

/**
 * Jellyfin has no "parent collection" field on a movie, so the index is built the other way around:
 * load every BoxSet, then the parts of each one (`parentId = BoxSet`), restricted to the scope's item type.
 */
export function getCinemaCollectionIndexQuery(api: Api | undefined, userId: string | undefined, scope: CinemaScope) {
    const boxSetParams = indexParams(scope, userId, {
        includeItemTypes: [BaseItemKind.BoxSet],
        fields: [ItemFields.SortName]
    });
    return queryOptions({
        queryKey: [...cinemaKey(api, userId), 'CollectionIndex', scope, boxSetParams],
        queryFn: async ({ signal }): Promise<CinemaCollection[]> => {
            const libraryApi = getLibraryApi(requireCinemaApi(api, userId, scope));
            const boxSets = await fetchAllItems(async startIndex =>
                (await libraryApi.getItems({ ...boxSetParams, startIndex }, { signal })).data);
            const collections = await mapLimit(boxSets, PARALLEL_REQUESTS, async item => {
                if (!item.Id) return { item, members: [] };
                const memberParams = indexParams(scope, userId, { parentId: item.Id, limit: MEMBER_LIMIT });
                const members = await fetchAllItems(async startIndex =>
                    (await libraryApi.getItems({ ...memberParams, startIndex }, { signal })).data, MEMBER_LIMIT);
                return { item, members: sortMembers(members) };
            });
            return collections.filter(collection => collection.members.length > 0);
        },
        enabled: canFetch(api, userId, scope),
        staleTime: THIRTY_MINUTES,
        gcTime: THIRTY_MINUTES,
        refetchOnWindowFocus: false
    });
}

/** Only the leading actors of a title count, so cameos and extras do not make anyone a regular. */
const ACTORS_PER_TITLE = 12;
const PERSON_TYPES: Record<string, DiscoverGroup> = { Director: 'directors', Actor: 'actors' };

type PeopleIndex = Record<DiscoverGroup, Map<string, CinemaPerson>>;

function addCredits(people: PeopleIndex, item: BaseItemDto & { Id: string }) {
    let actors = 0;
    for (const credit of item.People ?? []) {
        const group = credit.Type ? PERSON_TYPES[credit.Type] : undefined;
        if (!group || !credit.Id || !credit.Name) continue;
        actors += group === 'actors' ? 1 : 0;
        if (group === 'actors' && actors > ACTORS_PER_TITLE) continue;
        const person = people[group].get(credit.Id) ?? { id: credit.Id, name: credit.Name, itemIds: [] };
        if (!person.itemIds.includes(item.Id)) person.itemIds.push(item.Id);
        people[group].set(credit.Id, person);
    }
}

/** Groups the credits of the library's titles into directors and actors. */
export function collectPeople(items: readonly BaseItemDto[]): CinemaPeople {
    const people: PeopleIndex = { directors: new Map(), actors: new Map() };
    for (const item of items) {
        if (item.Id) addCredits(people, item as BaseItemDto & { Id: string });
    }
    return { directors: [...people.directors.values()], actors: [...people.actors.values()] };
}

/**
 * Jellyfin cannot list the people of one library, so their credits are read from the titles. That payload is large,
 * which is why it is a separate query that only runs while a people group is enabled.
 */
export function getCinemaPeopleQuery(api: Api | undefined, userId: string | undefined, scope: CinemaScope) {
    const params = indexParams(scope, userId, { fields: [ItemFields.People], enableImages: false, enableUserData: false });
    return queryOptions({
        queryKey: [...cinemaKey(api, userId), 'People', scope, params],
        queryFn: async ({ signal }): Promise<CinemaPeople> => {
            const libraryApi = getLibraryApi(requireCinemaApi(api, userId, scope));
            return collectPeople(await fetchAllItems(async startIndex => (await libraryApi.getItems({ ...params, startIndex }, { signal })).data));
        },
        enabled: canFetch(api, userId, scope),
        staleTime: THIRTY_MINUTES,
        gcTime: THIRTY_MINUTES,
        refetchOnWindowFocus: false
    });
}

export function useCinemaPeople(scope: CinemaScope, enabled = true) {
    const { api, user } = useApi();
    const options = getCinemaPeopleQuery(api, user?.Id, scope);
    return useQuery({ ...options, enabled: options.enabled !== false && enabled });
}

export function usePrefetchCollectionIndex(scope: CinemaScope) {
    const { api, user } = useApi();
    const queryClient = useQueryClient();
    return useCallback(() => {
        if (canFetch(api, user?.Id, scope)) {
            void queryClient.prefetchQuery(getCinemaCollectionIndexQuery(api, user?.Id, scope));
        }
    }, [api, queryClient, scope, user?.Id]);
}

export const groupingExcludedKey = (serverId: string) => `cinemaGroupingExcluded:${serverId}`;
export const collectionGenresKey = (serverId: string) => `cinemaCollectionGenres:${serverId}`;
export const hiddenCollectionsKey = (serverId: string) => `cinemaCollectionsHidden:${serverId}`;
/** Set once the three collection columns are stored independently of each other. */
export const collectionMatrixKey = (serverId: string) => `cinemaCollectionMatrix:${serverId}`;
export const discoverAutoKey = (category: DiscoverAuto) => `cinemaDiscoverAuto:${category}`;
export const DECADE_GENRES_KEY = 'cinemaDecadeGenres';
export const hiddenGenresKey = (serverId: string) => `cinemaHiddenGenres:${serverId}`;

export function parseExcluded(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

function useServerIdSet(keyFor: (serverId: string) => string): ReadonlySet<string> {
    const { __legacyApiClient__: client } = useApi();
    const key = keyFor(client?.serverId() || '');
    const raw = useUserSetting(() => userSettings.get(key, false) ?? '');
    return useMemo(() => new Set(parseExcluded(raw)), [raw]);
}

function useServerFlag(keyFor: (serverId: string) => string) {
    const { __legacyApiClient__: client } = useApi();
    const key = keyFor(client?.serverId() || '');
    return useUserSetting(() => userSettings.get(key, false) === 'true');
}

/** Which collections show up as a stack, under "Collections" and under "Discover". */
export interface CollectionRoles {
    /** Collections that never become a stack. */
    excluded: ReadonlySet<string>;
    /** Collections left out of the "Collections" section. */
    hidden: ReadonlySet<string>;
    discover: ReadonlySet<string>;
}

/**
 * The stored collection roles. "Discover" collections used to be hidden from "Collections" and never stacked;
 * until the user edits the roles, that earlier behaviour is derived from the "Discover" selection.
 */
export function useCollectionRoles(): CollectionRoles {
    const excluded = useServerIdSet(groupingExcludedKey);
    const hidden = useServerIdSet(hiddenCollectionsKey);
    const discover = useServerIdSet(collectionGenresKey);
    const migrated = useServerFlag(collectionMatrixKey);
    return useMemo(() => (migrated ?
        { excluded, hidden, discover } :
        { excluded: new Set([ ...excluded, ...discover ]), hidden: discover, discover }),
    [discover, excluded, hidden, migrated]);
}

export function setCollectionRoles(serverId: string, roles: CollectionRoles) {
    storeIds(groupingExcludedKey(serverId), [...roles.excluded]);
    storeIds(hiddenCollectionsKey(serverId), [...roles.hidden]);
    storeIds(collectionGenresKey(serverId), [...roles.discover]);
    userSettings.set(collectionMatrixKey(serverId), 'true', false);
}

/** The computed "Discover" categories; each can be turned off on its own. */
export type DiscoverAuto = CinemaTheme | DiscoverGroup;
export const DISCOVER_AUTOS: readonly DiscoverAuto[] = [ ...CINEMA_THEMES, ...DISCOVER_GROUPS ];

const readAutos = () => Object.fromEntries(DISCOVER_AUTOS.map(category =>
    [ category, userSettings.get(discoverAutoKey(category), false) !== 'false' ])) as Record<DiscoverAuto, boolean>;

/** Which computed "Discover" categories are on; all of them unless the user turned them off. */
export function useDiscoverAutos(): Readonly<Record<DiscoverAuto, boolean>> {
    const serialized = useUserSetting(() => JSON.stringify(readAutos()));
    return useMemo(() => JSON.parse(serialized) as Record<DiscoverAuto, boolean>, [serialized]);
}

export function setDiscoverAuto(category: DiscoverAuto, enabled: boolean) {
    userSettings.set(discoverAutoKey(category), String(enabled), false);
}

const storeIds = (key: string, ids: readonly string[]) =>
    userSettings.set(key, JSON.stringify([...new Set(ids)].sort((a, b) => a.localeCompare(b))), false);

/** IDs of genres the user hid from the genre overview, stored per server; none by default. */
export const useHiddenGenres = () => useServerIdSet(hiddenGenresKey);

export function setHiddenGenres(serverId: string, ids: readonly string[]) {
    storeIds(hiddenGenresKey(serverId), ids);
}

/** The decades switch keeps its earlier key, so a previous "no decades" choice carries over. */
export const genreSectionKey = (section: GenreSection) =>
    (section === 'decades' ? DECADE_GENRES_KEY : `cinemaGenreSection:${section}`);

const readSections = (): Record<GenreSection, boolean> => ({
    genres: userSettings.get(genreSectionKey('genres'), false) !== 'false',
    decades: userSettings.get(genreSectionKey('decades'), false) !== 'false',
    collections: userSettings.get(genreSectionKey('collections'), false) !== 'false',
    discover: userSettings.get(genreSectionKey('discover'), false) !== 'false'
});

/** Which sections the genres overview offers; every section is on unless the user turned it off. */
export function useGenreSections(): Readonly<Record<GenreSection, boolean>> {
    const serialized = useUserSetting(() => JSON.stringify(readSections()));
    return useMemo(() => JSON.parse(serialized) as Record<GenreSection, boolean>, [serialized]);
}

export function setGenreSectionVisible(section: GenreSection, visible: boolean) {
    userSettings.set(genreSectionKey(section), String(visible), false);
}

/**
 * The collection index for grouping. `openedId` is a collection whose own titles are being shown,
 * so they are listed one by one instead of being stacked into that very collection again.
 */
export function useCinemaCollectionIndex(scope: CinemaScope, enabled = true, openedId?: string) {
    const { api, user } = useApi();
    const options = getCinemaCollectionIndexQuery(api, user?.Id, scope);
    const query = useQuery({ ...options, enabled: options.enabled !== false && enabled });
    const { excluded } = useCollectionRoles();
    const index = useMemo(
        () => query.data ? buildCollectionIndex(query.data, new Set([ ...excluded, ...(openedId ? [openedId] : []) ])) : undefined,
        [query.data, excluded, openedId]
    );
    return { query, index };
}

/** All collections on the server, independent of a library, for the grouping preferences. */
export function useCinemaBoxSets() {
    const { api, user } = useApi();
    const userId = user?.Id;
    return useQuery({
        queryKey: [...cinemaKey(api, userId), 'BoxSets'],
        queryFn: async ({ signal }): Promise<BaseItemDto[]> => {
            if (!api || !userId) throw new Error('A server and user are required.');
            const libraryApi = getLibraryApi(api);
            return fetchAllItems(async startIndex => (await libraryApi.getItems({
                userId,
                includeItemTypes: [BaseItemKind.BoxSet],
                recursive: true,
                sortBy: [ItemSortBy.SortName],
                sortOrder: [SortOrder.Ascending],
                fields: [ItemFields.SortName, ItemFields.ChildCount],
                enableImageTypes: [ImageType.Primary],
                imageTypeLimit: 1,
                enableTotalRecordCount: true,
                startIndex,
                limit: INDEX_PAGE_SIZE
            }, { signal })).data);
        },
        enabled: !!api && !!userId,
        staleTime: TEN_MINUTES
    });
}

/** Every movie and series genre of the server, for the visibility settings. */
export function useCinemaGenres() {
    const { api, user } = useApi();
    const userId = user?.Id;
    return useQuery({
        queryKey: [...cinemaKey(api, userId), 'Genres'],
        queryFn: async ({ signal }): Promise<BaseItemDto[]> => {
            if (!api || !userId) throw new Error('A server and user are required.');
            const genreApi = getGenreApi(api);
            return fetchAllItems(async startIndex => (await genreApi.getGenres({
                userId,
                includeItemTypes: [BaseItemKind.Movie, BaseItemKind.Series],
                sortBy: [ItemSortBy.SortName],
                sortOrder: [SortOrder.Ascending],
                enableImages: false,
                enableTotalRecordCount: true,
                startIndex,
                limit: INDEX_PAGE_SIZE
            }, { signal })).data);
        },
        enabled: !!api && !!userId,
        staleTime: TEN_MINUTES
    });
}
