# @kanopai/kit

The dependency-free zip writer of the packaging, Node built-ins only: `src/zip.ts` (`collectEntries`, `writeZip`).
`scripts/package/main.ts` imports it by path to build the package's own zip. The run kit for the client's teams that
this package used to build left with decision 32.15 (`docs/DECISIONS.md`).
