/**
 * The game's version, from package.json: Vite writes it into the build as
 * `__APP_VERSION__`. Code run without Vite (unit tests, tools) sees "dev".
 */
declare const __APP_VERSION__: string | undefined;

export const appVersion: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
