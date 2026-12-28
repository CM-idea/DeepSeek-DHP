/**
 * Host half of the turn-stats bundle; the Client module owns every surface.
 * The row exists so the bundle patch can select this package and the browser
 * half can be served from its `./client` export.
 */
export function apply() {}
