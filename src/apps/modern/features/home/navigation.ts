export type CinemaMedia = 'movies' | 'series';
export type CinemaView = 'all' | 'quiz' | 'collections' | 'genres';
/** Categories that are computed from the library for the "Discover" section. */
export type CinemaTheme = 'short' | 'long' | 'top' | 'new';
export const CINEMA_THEMES: readonly CinemaTheme[] = [ 'short', 'long', 'top', 'new' ];
/** People groups in "Discover"; each opens a bento of directors or actors. */
export type DiscoverGroup = 'directors' | 'actors';
export const DISCOVER_GROUPS: readonly DiscoverGroup[] = [ 'directors', 'actors' ];
/** Second level of the genres tab: one bento of sub categories per section. */
export type GenreSection = 'genres' | 'decades' | 'collections' | 'discover';
export const GENRE_SECTIONS: readonly GenreSection[] = [ 'genres', 'decades', 'collections', 'discover' ];

const isGenreSection = (value: string | null): value is GenreSection => GENRE_SECTIONS.includes(value as GenreSection);
const isTheme = (value: string | null): value is CinemaTheme => CINEMA_THEMES.includes(value as CinemaTheme);
const isGroup = (value: string | null): value is DiscoverGroup => DISCOVER_GROUPS.includes(value as DiscoverGroup);

export function readCinemaLocation(params: URLSearchParams) {
    const media: CinemaMedia = params.get('media') === 'series' ? 'series' : 'movies';
    const requestedView = params.get('view');
    // The movie quiz only exists for movies; shows fall back to the overview.
    const view: CinemaView = requestedView === 'collections' || requestedView === 'genres'
        || (requestedView === 'quiz' && media === 'movies') ? requestedView : 'all';
    const requestedTheme = params.get('theme');
    const decade = Number(params.get('decade'));
    const section = params.get('section');
    const group = params.get('group');
    const inGroup = view === 'genres' && isGroup(group);
    return {
        media,
        view,
        collectionId: view === 'collections' ? params.get('collection') : null,
        genreId: view === 'genres' ? params.get('genre') : null,
        theme: view === 'genres' && isTheme(requestedTheme) ? requestedTheme : null,
        decade: view === 'genres' && Number.isInteger(decade) && decade > 0 && decade % 10 === 0 ? decade : null,
        boxSetId: view === 'genres' ? params.get('boxset') : null,
        section: view === 'genres' && isGenreSection(section) ? section : null,
        /** A people group within "Discover", and a person of it whose titles are shown. */
        group: inGroup ? group : null,
        personId: inGroup ? params.get('person') : null,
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
    /** The genres section a category belongs to, so "back" returns to it. */
    section?: GenreSection;
    group?: DiscoverGroup;
    person?: string;
    title?: string;
}

/** Detail parameters and the tab they belong to; a person only exists within a people group. */
const DETAIL_PARAMS: ReadonlyArray<[keyof CinemaDetail, CinemaView | null]> = [
    [ 'collection', 'collections' ],
    [ 'genre', 'genres' ],
    [ 'theme', 'genres' ],
    [ 'decade', 'genres' ],
    [ 'boxset', 'genres' ],
    [ 'section', 'genres' ],
    [ 'group', 'genres' ],
    [ 'person', 'genres' ],
    [ 'title', null ]
];

export function cinemaUrl(media: CinemaMedia, view: CinemaView, detail: CinemaDetail = {}) {
    const params = new URLSearchParams({ media, view });
    for (const [ key, tab ] of DETAIL_PARAMS) {
        const value = detail[key];
        if (!value || (tab && tab !== view) || (key === 'person' && !detail.group)) continue;
        params.set(key, String(value));
    }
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
