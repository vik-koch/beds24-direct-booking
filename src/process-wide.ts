// One value for the whole process, made by the first caller: Express's bundle and Angular's each
// carry the modules that ask, and both must take the same one.
export const processWide = <T>(name: string, make: () => T): T =>
  ((globalThis as Record<symbol, unknown>)[Symbol.for(name)] ??= make()) as T;
