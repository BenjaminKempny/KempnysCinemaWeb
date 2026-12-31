/**
 * The zoom between the levels of the genres tab. The overlay is plain DOM inside `.cinemaHome`, so it survives
 * React swapping one level for the next: it grows from a tile to the new level (or shrinks back), and the
 * picture only gently dims while it moves and then cross-fades into the content that appears underneath.
 */

export const ZOOM_MS = 380;
const ZOOM_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Cross-fade from the zoomed picture into the new level once the zoom has arrived. */
const SETTLE_MS = 320;
/** How much of the picture is left when the zoom in arrives, before it cross-fades into the content. */
const DIMMED = 0.55;
/** A remembered zoom is only played if the next level mounts right after the click. */
const PENDING_MS = 1500;

export interface ZoomVisual {
    src?: string;
    title: string;
    meta: string;
    /** Overview tiles use the large typography. */
    large: boolean;
}

interface Box {
    top: number;
    left: number;
    width: number;
    height: number;
}

export const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const canZoom = (element?: Element | null): element is HTMLElement =>
    !!element && typeof (element as HTMLElement).animate === 'function' && !prefersReducedMotion();

export function tileVisual(tile: Element): ZoomVisual {
    const image = tile.querySelector<HTMLImageElement>('img.bentoTileImage');
    return {
        src: image?.currentSrc || image?.src || undefined,
        title: tile.querySelector('.bentoTileTitle')?.textContent ?? '',
        meta: tile.querySelector('.bentoTileMeta')?.textContent ?? '',
        large: tile.classList.contains('genreMainTile')
    };
}

/**
 * The part of `element` that is visible in the scrolling page, i.e. the area a level fills on screen.
 * With `fill` it reaches down to the end of the page even if the element is still shorter (e.g. while loading).
 */
export function visibleArea(element: Element, fill = false): Box {
    const rect = element.getBoundingClientRect();
    const page = element.closest('.cinemaPage')?.getBoundingClientRect();
    const top = Math.max(rect.top, page?.top ?? 0);
    const end = (page?.bottom ?? window.innerHeight) - 24;
    const bottom = fill ? end : Math.min(rect.bottom, end);
    return { top, left: rect.left, width: rect.width, height: Math.max(bottom - top, 0) };
}

function span(className: string, text?: string) {
    const element = document.createElement('span');
    element.className = className;
    if (text) element.textContent = text;
    return element;
}

function createOverlay(visual: ZoomVisual) {
    const overlay = document.createElement('div');
    overlay.className = visual.large ? 'genreZoom genreZoom-main' : 'genreZoom';
    overlay.setAttribute('aria-hidden', 'true');
    const art = span('genreZoomArt');
    if (visual.src) {
        const image = document.createElement('img');
        image.className = 'bentoTileImage is-loaded';
        image.alt = '';
        image.src = visual.src;
        art.append(image);
    }
    art.append(span('bentoTileShade'));
    const content = span('bentoTileContent genreZoomContent');
    content.append(span('bentoTileTitle', visual.title), span('bentoTileMeta', visual.meta));
    overlay.append(art, content);
    return { overlay, art, content };
}

/**
 * Zooms from `from` to `to` (viewport boxes). `direction` 'in' dims the picture while growing and cross-fades
 * it into the new level afterwards; 'out' brings the picture back while shrinking onto the tile.
 * `onArrive` runs when the overlay reaches `to`, i.e. when the level underneath should switch.
 * The returned function stops a zoom that has not arrived yet.
 */
export function playZoom({ host, from, to, visual, direction, onArrive }: {
    host: HTMLElement;
    from: Box;
    to: Box;
    visual: ZoomVisual;
    direction: 'in' | 'out';
    onArrive: () => void;
}): () => void {
    const { overlay, art, content } = createOverlay(visual);
    const origin = host.getBoundingClientRect();
    const frame = (box: Box) => ({
        top: `${box.top - origin.top}px`, left: `${box.left - origin.left}px`, width: `${box.width}px`, height: `${box.height}px`
    });
    host.append(overlay);
    const timing = { duration: ZOOM_MS, easing: ZOOM_EASING, fill: 'both' as const };
    const zooming = direction === 'in';
    const animations = [
        overlay.animate([ frame(from), frame(to) ], timing),
        art.animate(zooming ? [ { opacity: 1 }, { opacity: DIMMED } ] : [ { opacity: DIMMED * 0.4 }, { opacity: 1 } ],
            { ...timing, easing: 'ease-in-out' }),
        content.animate(zooming ? [ { opacity: 1 }, { opacity: 0 } ] : [ { opacity: 0 }, { opacity: 1 } ], {
            ...timing, duration: ZOOM_MS * 0.45, delay: zooming ? 0 : ZOOM_MS * 0.55, easing: 'ease-out'
        })
    ];
    let arrived = false;
    animations[0].onfinish = () => {
        arrived = true;
        onArrive();
        // Zooming in, the picture melts into the new level; zooming out, the tile underneath looks the same.
        const settle = overlay.animate([ { opacity: 1 }, { opacity: 0 } ], {
            duration: zooming ? SETTLE_MS : 120, easing: 'ease-out', fill: 'forwards'
        });
        settle.onfinish = () => overlay.remove();
    };
    return () => {
        if (arrived) return;
        for (const animation of animations) animation.cancel();
        overlay.remove();
    };
}

interface PendingZoom {
    url: string;
    time: number;
    from: Box;
    visual: ZoomVisual;
}

let opening: PendingZoom | undefined;
let returning: { url: string; time: number } | undefined;
const fresh = (entry?: { time: number }) => !!entry && Date.now() - entry.time < PENDING_MS;

/** Remembers the tile a category was opened from, so the category view can zoom out of it once mounted. */
export function rememberOpen(url: string, from: Box, visual: ZoomVisual) {
    opening = { url, time: Date.now(), from, visual };
}

/**
 * The zoom into the category at `url`, if it was just opened from a tile. It stays available until
 * `clearOpen`, because StrictMode mounts effects twice and the first run is torn down right away.
 */
export const peekOpen = (url: string) => (fresh(opening) && opening?.url === url ? opening : undefined);

export function clearOpen() {
    opening = undefined;
}

/** Remembers the category that was just left, so its section can zoom back into the tile. */
export function rememberReturn(url: string) {
    returning = { url, time: Date.now() };
}

/** The category that was just left, until `clearReturn`. */
export const peekReturn = () => (fresh(returning) ? returning?.url : undefined);

export function clearReturn() {
    returning = undefined;
}
