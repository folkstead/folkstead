/**
 * The Nest token for the app's configuration. Each library declares only the fields it reads, as an interface of its own,
 * which the app's `AppConfig` satisfies.
 */
export const APP_CONFIG = Symbol("app-config");
