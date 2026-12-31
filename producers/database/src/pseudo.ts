/**
 * Names that are never a column of a relation when they follow "NAME.": Oracle pseudo-columns (COUR.ROWID), sequence
 * pseudo-columns, and the methods of PL/SQL collections (a local collection named like a table: TITU.COUNT). Shared
 * with the code scanner (producers/data-access), so that both producers read the same names as language.
 */
export const PSEUDO_COLUMNS: ReadonlySet<string> = new Set([
  "ROWID",
  "ROWNUM",
  "LEVEL",
  "ORA_ROWSCN",
  "OBJECT_VALUE",
  "COLUMN_VALUE",
  "NEXTVAL",
  "CURRVAL",
  "SYSDATE",
  "USER",
  "COUNT",
  "FIRST",
  "LAST",
  "EXISTS",
  "DELETE",
  "EXTEND",
]);
