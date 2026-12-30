import globalize from 'lib/globalize';

import type { CinemaMedia } from '../navigation';

export function titleCount(count: number, media: CinemaMedia) {
    const key = media === 'movies' ? 'CinemaMovieCount' : 'CinemaSeriesCount';
    return globalize.translate(count === 1 ? `${key}One` : key, count);
}

export function themeTitle(theme: 'short' | 'top', media: CinemaMedia) {
    if (theme === 'top') return globalize.translate('CinemaThemeTop');
    return globalize.translate(media === 'movies' ? 'CinemaThemeShortMovies' : 'CinemaThemeShortSeries');
}

export const decadeTitle = (decade: number) => globalize.translate('CinemaDecadeLabel', String(decade));
