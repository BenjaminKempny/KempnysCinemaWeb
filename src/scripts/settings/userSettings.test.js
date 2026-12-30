import { describe, expect, it, vi } from 'vitest';

import { UserSettings } from './userSettings';

vi.mock('../browser', () => ({ default: {} }));
vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: {} }));

describe('disableCollectionOperations', () => {
    it('reads back the locally stored value', () => {
        const settings = new UserSettings();
        settings.displayPrefs = { CustomPrefs: {} };
        expect(settings.disableCollectionOperations()).toBe(true);
        settings.disableCollectionOperations(false);
        expect(settings.disableCollectionOperations()).toBe(false);
        settings.disableCollectionOperations(true);
        expect(settings.disableCollectionOperations()).toBe(true);
    });
});
