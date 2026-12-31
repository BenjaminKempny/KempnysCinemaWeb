import { describe, expect, it } from 'vitest';
import { cinemaUrl, readCinemaLocation } from './navigation';

describe('cinema navigation', () => {
    it('defaults unknown parameters to movies and all', () => {
        expect(readCinemaLocation(new URLSearchParams('media=bad&view=bad&collection=hidden'))).toEqual({
            media: 'movies', view: 'all', collectionId: null, genreId: null, theme: null, decade: null, boxSetId: null, section: null, group: null, personId: null, title: ''
        });
    });

    it('offers the quiz view for movies only', () => {
        expect(readCinemaLocation(new URLSearchParams('media=movies&view=quiz')).view).toBe('quiz');
        expect(readCinemaLocation(new URLSearchParams('media=series&view=quiz')).view).toBe('all');
    });

    it('keeps a collection and its encoded title in the selected media context', () => {
        const url = cinemaUrl('series', 'collections', { collection: '123', title: 'Sci-Fi & Fantasy' });
        expect(readCinemaLocation(new URLSearchParams(url.split('?')[1]))).toEqual({
            media: 'series', view: 'collections', collectionId: '123', genreId: null, theme: null, decade: null, boxSetId: null, section: null, group: null, personId: null, title: 'Sci-Fi & Fantasy'
        });
    });

    it('reads decade and collection categories in the genres tab only', () => {
        const read = (url: string) => readCinemaLocation(new URLSearchParams(url.split('?')[1]));
        expect(read(cinemaUrl('movies', 'genres', { decade: 2000 }))).toMatchObject({ decade: 2000, boxSetId: null });
        expect(read(cinemaUrl('movies', 'genres', { boxset: 'set' }))).toMatchObject({ decade: null, boxSetId: 'set' });
        expect(readCinemaLocation(new URLSearchParams('view=genres&decade=2005')).decade).toBeNull();
        expect(cinemaUrl('movies', 'all', { decade: 2000, boxset: 'set' })).toBe('/home?media=movies&view=all');
    });

    it('reads known genre sections in the genres tab only', () => {
        const read = (url: string) => readCinemaLocation(new URLSearchParams(url.split('?')[1]));
        expect(read(cinemaUrl('movies', 'genres', { section: 'discover' })).section).toBe('discover');
        expect(read(cinemaUrl('movies', 'genres', { section: 'decades', decade: 1990 }))).toMatchObject({ section: 'decades', decade: 1990 });
        expect(readCinemaLocation(new URLSearchParams('view=genres&section=bad')).section).toBeNull();
        expect(cinemaUrl('movies', 'all', { section: 'genres' })).toBe('/home?media=movies&view=all');
    });

    it('reads a person only within a people group', () => {
        const read = (url: string) => readCinemaLocation(new URLSearchParams(url.split('?')[1]));
        expect(read(cinemaUrl('movies', 'genres', { section: 'discover', group: 'actors', person: 'p' })))
            .toMatchObject({ group: 'actors', personId: 'p' });
        expect(cinemaUrl('movies', 'genres', { person: 'p' })).toBe('/home?media=movies&view=genres');
        expect(readCinemaLocation(new URLSearchParams('view=genres&group=bad&person=p'))).toMatchObject({ group: null, personId: null });
    });

    it('keeps theme tiles in the genres tab only and ignores unknown themes', () => {
        expect(readCinemaLocation(new URLSearchParams(cinemaUrl('movies', 'genres', { theme: 'short' }).split('?')[1])).theme).toBe('short');
        expect(readCinemaLocation(new URLSearchParams('view=genres&theme=bad')).theme).toBeNull();
        expect(cinemaUrl('movies', 'all', { theme: 'top' })).toBe('/home?media=movies&view=all');
    });

    it('does not carry detail filters into a different tab', () => {
        expect(cinemaUrl('movies', 'all', { genre: 'abc', collection: '123' })).toBe('/home?media=movies&view=all');
    });
});
