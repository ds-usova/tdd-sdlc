// Looking a key read from outside up in a table of the scripts' own.

/**
 * A table's own entry for a key read from a file, an argument or a payload. undefined for a key the table only
 * inherits, as every plain object inherits "constructor" and "toString".
 */
export function own<T>(table: { [key: string]: T }, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
