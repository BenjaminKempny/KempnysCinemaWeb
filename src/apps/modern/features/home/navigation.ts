export type CinemaMedia = 'movies' | 'series';
export type CinemaView = 'all' | 'quiz' | 'collections' | 'genres';
export type CinemaTheme = 'short' | 'top';

export function readCinemaLocation(params: URLSearchParams) {
    const media: CinemaMedia = params.get('media') === 'series' ? 'series' : 'movies';
    const requestedView = params.get('view');
    // The movie quiz only exists for movies; shows fall back to the overview.
    const view: CinemaView = requestedView === 'collections' || requestedView === 'genres'
        || (requestedView === 'quiz' && media === 'movies') ? requestedView : 'all';
    const requestedTheme = params.get('theme');
    const decade = Number(params.get('decade'));
    return {
        media,
        view,
        collectionId: view === 'collections' ? params.get('collection') : null,
        genreId: view === 'genres' ? params.get('genre') : null,
        theme: view === 'genres' && (requestedTheme === 'short' || requestedTheme === 'top') ? requestedTheme as CinemaTheme : null,
        decade: view === 'genres' && Number.isInteger(decade) && decade > 0 && decade % 10 === 0 ? decade : null,
        boxSetId: view === 'genres' ? params.get('boxset') : null,
        title: params.get('title') || ''
    };
}

export interface CinemaDetail {
    collection?: string;
    genre?: string;
    theme?: CinemaTheme;
    decade?: number | string;
    /** A collection that is shown as a genre. */
    boxset?: string;
    title?: string;
}

export function cinemaUrl(media: CinemaMedia, view: CinemaView, detail?: CinemaDetail) {
    const params = new URLSearchParams({ media, view });
    if (detail?.collection && view === 'collections') params.set('collection', detail.collection);
    if (detail?.genre && view === 'genres') params.set('genre', detail.genre);
    if (detail?.theme && view === 'genres') params.set('theme', detail.theme);
    if (detail?.decade && view === 'genres') params.set('decade', String(detail.decade));
    if (detail?.boxset && view === 'genres') params.set('boxset', detail.boxset);
    if (detail?.title) params.set('title', detail.title);
    return `/home?${params.toString()}`;
}

/** Routes that render the cinema UI and therefore hide the legacy app bar. */
const CINEMA_PATHS = [
    '/home',
    '/details',
    '/search',
    '/downloads',
    '/userprofile',
    '/mypreferencesmenu',
    '/mypreferencesdisplay',
    '/mypreferenceshome'
];

export function isCinemaPath(pathname: string) {
    return CINEMA_PATHS.includes(pathname);
}
