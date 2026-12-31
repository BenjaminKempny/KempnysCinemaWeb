import { type RefObject, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { canZoom, clearOpen, peekOpen, playZoom, rememberReturn, visibleArea } from './zoomOverlay';

/**
 * Opened from a tile, a level zooms out of it and its content fades in underneath; leaving it marks the
 * level so the parent can zoom back into the tile. Returns whether the content should fade in.
 */
export function useEnterZoom(root: RefObject<HTMLElement>) {
    const location = useLocation();
    const url = location.pathname + location.search;
    const [ entering ] = useState(() => !!peekOpen(url) && canZoom(document.body));
    useLayoutEffect(() => {
        const zoom = peekOpen(url);
        const view = root.current;
        const host = view?.closest<HTMLElement>('.cinemaHome');
        let stop: (() => void) | undefined;
        if (zoom && view && host && canZoom(view)) {
            const page = view.closest<HTMLElement>('.cinemaPage');
            if (page) page.scrollTop = 0;
            stop = playZoom({ host, from: zoom.from, to: visibleArea(view, true), visual: zoom.visual, direction: 'in', onArrive: clearOpen });
        }
        return () => {
            stop?.();
            rememberReturn(url);
        };
    }, [ root, url ]);
    return entering;
}
