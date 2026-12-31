import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import layoutManager from 'components/layoutManager';
import inputManager from 'scripts/inputManager';

/** Router state of a genre level that was opened from its parent level. */
export const FROM_PARENT = { cinemaGenreParent: true } as const;

const DIALOG = '[role="dialog"], [role="alertdialog"], .dialogContainer';

export const isDirectionalNavigation = () =>
    !!layoutManager.tv || document.documentElement.classList.contains('directionalNavigation');

function isTyping(element: Element | null) {
    return !!element?.matches('input, textarea, select, [contenteditable="true"]');
}

/**
 * Goes exactly one level up in the genres tab: back through the history when the parent level opened this one,
 * otherwise (e.g. after a deep link) by replacing the current entry with the parent level.
 * Also handles the remote's back key and, in the desktop layout, Escape.
 */
export function useGenreBack(parentUrl: string | undefined) {
    const navigate = useNavigate();
    const location = useLocation();
    const fromParent = !!(location.state as Partial<typeof FROM_PARENT> | null)?.cinemaGenreParent;

    const goUp = useCallback(() => {
        if (!parentUrl) return;
        if (fromParent) navigate(-1);
        else navigate(parentUrl, { replace: true });
    }, [fromParent, navigate, parentUrl]);

    useEffect(() => {
        if (!parentUrl) return;
        const onCommand = (event: Event) => {
            if ((event as CustomEvent<{ command?: string }>).detail?.command !== 'back') return;
            if (event.target instanceof Element && event.target.closest(DIALOG)) return;
            event.preventDefault();
            goUp();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            // The TV and modern layouts already turn Escape into the back command above.
            if (event.key !== 'Escape' || event.defaultPrevented || layoutManager.tv || layoutManager.modern) return;
            if (document.querySelector(DIALOG) || isTyping(document.activeElement)) return;
            event.preventDefault();
            goUp();
        };
        inputManager.on(window, onCommand);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            inputManager.off(window, onCommand);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [goUp, parentUrl]);

    return goUp;
}
