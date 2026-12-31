// The SQL reading that the code scanner (producers/data-access) shares with this producer: the tokenizer and the
// name scanner of code. Embedded SQL then yields the same names as the PL/SQL of the schema, read the same way.
export { identValue, RESERVED } from "./cursor.ts";
export type { FactSink, RawRef, RefSource } from "./facts.ts";
export { type Token, tokenize } from "./lexer.ts";
export { PSEUDO_COLUMNS } from "./pseudo.ts";
export { type ScanOptions, scanRefs } from "./refs.ts";
export { decode, type Encoding, sha256 } from "./text.ts";
