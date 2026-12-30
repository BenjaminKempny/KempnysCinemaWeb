import * as userSettings from 'scripts/settings/userSettings';

/** Theme used for the dashboard while the light appearance is enabled. */
export const LIGHT_DASHBOARD_THEME = 'light';

/** The light appearance applies to the dashboard too; otherwise the configured dashboard theme is used. */
export function resolveDashboardTheme(dashboardTheme?: string) {
    return userSettings.cinemaAppearance() === 'dark' ? dashboardTheme : LIGHT_DASHBOARD_THEME;
}
