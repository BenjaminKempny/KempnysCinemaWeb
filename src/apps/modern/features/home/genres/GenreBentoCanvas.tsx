import React, { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';

import globalize from 'lib/globalize';

import { RequestState } from '../MediaCard';
import { type CinemaDetail, cinemaUrl } from '../navigation';
import type { CinemaScope } from '../utils';
import { useCinemaCollectionIndex, useCinemaLibraryIndex, useCollectionGenres, useDecadeGenres, useHiddenGenres, usePrefetchCollectionIndex } from './genreApi';
import GenreTile from './GenreTile';
import {
    arrangeBento, type CinemaTheme, type GenreSummary, matchesTheme, pickBackdrop, placeBento, rankCategories, sizeCluster,
    summarizeCollectionGenres, summarizeDecades, summarizeGenres, type TileSize
} from './grouping';
import { decadeTitle, themeTitle } from './labels';

import './genreBento.scss';

const THEMES: CinemaTheme[] = ['short', 'top'];
const CATEGORY_PARAM: Record<GenreSummary['kind'], (id: string) => CinemaDetail> = {
    genre: genre => ({ genre }),
    decade: decade => ({ decade }),
    collection: boxset => ({ boxset })
};
const SKELETON_SIZES = [ 'large', 'wide', 'wide', 'small', 'small', 'large', 'small', 'small', 'wide' ];

interface ThemeSummary extends Omit<GenreSummary, 'id' | 'name' | 'kind'> {
    theme: CinemaTheme;
}

/** Tracks how many columns the auto-fill grid currently resolves to (0 while unknown). */
function useGridColumns() {
    const [ grid, setGrid ] = useState<HTMLDivElement | null>(null);
    const [ columns, setColumns ] = useState(0);
    useEffect(() => {
        if (!grid) return;
        const update = () => setColumns(getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length);
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, [grid]);
    return [ setGrid, columns ] as const;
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

export default function GenreBentoCanvas({ scope }: Readonly<{ scope: CinemaScope }>) {
    const query = useCinemaLibraryIndex(scope);
    const prefetchCollections = usePrefetchCollectionIndex(scope);
    const showDecades = useDecadeGenres();
    const collectionGenres = useCollectionGenres();
    const hiddenGenres = useHiddenGenres();
    // Collection tiles join once their parts are known; until then the genres are already usable.
    const { query: collections } = useCinemaCollectionIndex(scope, query.isSuccess && collectionGenres.size > 0);
    const { refetch, isSuccess } = query;
    const [ gridRef, columns ] = useGridColumns();
    const retry = useCallback(() => {
        void refetch();
    }, [refetch]);

    // Warm the collection index while the user is still choosing a genre.
    useEffect(() => {
        if (isSuccess) prefetchCollections();
    }, [isSuccess, prefetchCollections]);

    const { genres, decades, themes } = useMemo(() => {
        const items = query.data ?? [];
        const used = new Set<string>();
        const genreList = summarizeGenres(items, used, hiddenGenres);
        const decadeSummaries = showDecades ? summarizeDecades(items, decadeTitle, used) : [];
        const genreSummaries = rankCategories(
            genreList,
            collectionGenres.size ? summarizeCollectionGenres(items, collections.data ?? [], collectionGenres, used) : []
        );
        const themeSummaries: ThemeSummary[] = THEMES.map(theme => {
            const matching = items.filter(item => matchesTheme(item, theme, scope.media));
            return {
                theme,
                count: matching.length,
                backdrop: pickBackdrop(matching, used)
            };
        }).filter(theme => theme.count > 0);
        return { genres: genreSummaries, decades: decadeSummaries, themes: themeSummaries };
    }, [collectionGenres, collections.data, hiddenGenres, query.data, scope.media, showDecades]);

    if (query.isPending || query.isError) {
        return query.isError ? <RequestState error retry={retry} /> : <BentoSkeleton />;
    }
    if (!genres.length && !decades.length && !themes.length) return <RequestState empty />;

    const genreTile = (genre: GenreSummary, size: TileSize, style?: CSSProperties, eager = false) => (
        <GenreTile key={`${genre.kind}:${genre.id}`} size={size} style={style} media={scope.media} title={genre.name} count={genre.count}
            backdrop={genre.backdrop} eager={eager} onIntent={prefetchCollections}
            to={cinemaUrl(scope.media, 'genres', { ...CATEGORY_PARAM[genre.kind](genre.id), title: genre.name })} />
    );
    const themeTile = (theme: ThemeSummary, size: TileSize, style?: CSSProperties) => (
        <GenreTile key={theme.theme} size={size} style={style} media={scope.media} title={themeTitle(theme.theme, scope.media)}
            eyebrow={globalize.translate('CinemaThemeEyebrow')} count={theme.count}
            backdrop={theme.backdrop} onIntent={prefetchCollections}
            to={cinemaUrl(scope.media, 'genres', { theme: theme.theme, title: themeTitle(theme.theme, scope.media) })} />
    );
    // Themes sit among the genres; genres stay ranked by size, the patterns spread the big tiles.
    // Decades stay together as a cluster in the top left corner, the other categories flow around it.
    const tiles = [
        ...sizeCluster<GenreSummary | ThemeSummary>(decades),
        ...arrangeBento<GenreSummary | ThemeSummary>(genres, themes)
    ];
    // Once the column count is known every tile gets an explicit area, so the last rows end without gaps.
    const placements = columns ? placeBento(tiles.map(({ size }) => size), columns, decades.length) : undefined;

    return (
        <div className='bentoCanvas' data-focus-region='genres'>
            <div ref={gridRef} className='bentoGrid'>
                {tiles.map(({ tile }, index) => {
                    const place = placements?.[index];
                    const size = place?.size ?? tiles[index].size;
                    const style = place && { gridArea: `${place.row} / ${place.column} / span ${place.rows} / span ${place.columns}` };
                    return 'theme' in tile ? themeTile(tile, size, style) : genreTile(tile, size, style, index < 4);
                })}
            </div>
        </div>
    );
}
