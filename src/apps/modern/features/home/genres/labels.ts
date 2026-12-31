import globalize from 'lib/globalize';

import type { CinemaMedia, CinemaTheme, DiscoverGroup, GenreSection } from '../navigation';

export function titleCount(count: number, media: CinemaMedia) {
    const key = media === 'movies' ? 'CinemaMovieCount' : 'CinemaSeriesCount';
    return globalize.translate(count === 1 ? `${key}One` : key, count);
}

const THEME_KEYS: Record<CinemaTheme, Record<CinemaMedia, string>> = {
    short: { movies: 'CinemaThemeShortMovies', series: 'CinemaThemeShortSeries' },
    long: { movies: 'CinemaThemeLongMovies', series: 'CinemaThemeLongSeries' },
    top: { movies: 'CinemaThemeTop', series: 'CinemaThemeTop' },
    new: { movies: 'CinemaThemeNew', series: 'CinemaThemeNew' }
};

export const themeTitle = (theme: CinemaTheme, media: CinemaMedia) => globalize.translate(THEME_KEYS[theme][media]);

const GROUP_KEYS: Record<DiscoverGroup, { title: string; count: string }> = {
    directors: { title: 'CinemaGroupDirectors', count: 'CinemaDirectorCount' },
    actors: { title: 'CinemaGroupActors', count: 'CinemaActorCount' }
};

export const groupTitle = (group: DiscoverGroup) => globalize.translate(GROUP_KEYS[group].title);

/** "12 Regisseure", "1 Schauspieler", … */
export function groupCount(group: DiscoverGroup, count: number) {
    const key = GROUP_KEYS[group].count;
    return globalize.translate(count === 1 ? `${key}One` : key, count);
}

export const decadeTitle = (decade: number) => globalize.translate('CinemaDecadeLabel', String(decade));

const SECTION_KEYS: Record<GenreSection, { title: string; count: string }> = {
    genres: { title: 'CinemaSectionGenres', count: 'CinemaGenreCount' },
    decades: { title: 'CinemaSectionDecades', count: 'CinemaDecadeCount' },
    collections: { title: 'CinemaSectionCollections', count: 'CinemaCollectionCount' },
    discover: { title: 'CinemaSectionDiscover', count: 'CinemaCategoryCount' }
};

export const sectionTitle = (section: GenreSection) => globalize.translate(SECTION_KEYS[section].title);

/** "24 Genres", "1 Jahrzehnt", … */
export function sectionCount(section: GenreSection, count: number) {
    const key = SECTION_KEYS[section].count;
    return globalize.translate(count === 1 ? `${key}One` : key, count);
}
