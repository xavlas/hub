# Brand tokens for the KanopAI frontend (from the Capgemini Brand Book v1.0, March 2026)

Extracted from `Capgemini_Brandbook_March-26.pdf` (pages 52 to 55 colour, 65 to 67 typography, 74 to 75 supporting elements). The brand book defers finer digital rules to the "digital UX / UI guidelines", which we do not have: where this file goes beyond the book, it says so.

## Colour

Primary palette (the only blues allowed; never create new shades of blue):

| Token | Name | Hex | RGB |
|---|---|---|---|
| `--cg-blue` | Capgemini Blue | `#0058AB` | 0 / 88 / 171 |
| `--cg-light-blue` | Light Blue | `#1DB8F2` | 29 / 184 / 242 |
| `--cg-dark-blue` | Capgemini Dark Blue | `#121A38` | 18 / 26 / 56 |
| `--cg-white` | White | `#FFFFFF` | 255 / 255 / 255 |

Secondary palette, "in small amounts to add a pop of colour such as highlighting messaging or in infographics"; the brand book allows secondaries and blue tints "only for digital interface design and data visualisation", which is our case:

| Token | Name | Hex |
|---|---|---|
| `--cg-turquoise` | Turquoise | `#00D5D0` |
| `--cg-yellow` | Yellow | `#FEB100` |
| `--cg-orange` | Orange | `#FF816E` |
| `--cg-lilac` | Lilac | `#D4D3F1` |
| `--cg-teal` | Teal | `#00828E` |
| `--cg-terracotta` | Terracotta | `#BE4D00` |
| `--cg-deep-red` | Deep Red | `#8F3237` |
| `--cg-purple` | Purple | `#71609E` |

Approved pairings (accessibility, page 54): on Capgemini Blue, white (AAA) and Light Blue (AA 18+); on Light Blue, Dark Blue (AAA) and Blue (AA 18+); on Dark Blue, white (AAA), Light Blue (AAA), Turquoise, Yellow, Orange, Lilac (AAA); on white, Dark Blue (AAA), Blue (AAA), Teal (AA), Terracotta (AA), Deep Red (AAA), Purple (AA); Dark Blue on Turquoise, Yellow, Orange and Lilac (AAA).

Progress-bar gradient (used across the book as the signature line and inside stylized icons): Dark Blue `#121A38` → Capgemini Blue `#0058AB` → Light Blue `#1DB8F2` → Turquoise `#00D5D0`.

Don'ts (page 55): no new shades of blue, no disproportionate use of secondaries, no unapproved combinations, no tints or shades of secondaries, no colours outside the palette.

### Mapping to KanopAI statuses (our choice, not the book's)

The kernel's statuses need distinct, accessible colours on white. Proposal: `asserted` Capgemini Blue; `confirmed` (level) Teal; `hypothesis` Lilac fill with Dark Blue text; `contradiction` Orange; `refuted` Deep Red; `gap` Yellow fill with Dark Blue text; `to_confirm` Purple. Neutral chrome: white surfaces, `#F2F2F2`-like light grey from the book's own page backgrounds for panels (a tint of grey, not of blue), Dark Blue for text. To be validated against the digital UX / UI guidelines if we obtain them.

## Typography

- Brand typeface **Ubuntu** (Light, Regular, Medium, Bold, Italic), open source on Google Fonts; "only download Ubuntu from our visual identity guidelines site" for official files. System fallback **Verdana** when Ubuntu is unavailable.
- Hierarchy (page 67): hero statements and headlines in Regular, Medium, Medium Italic or Light; introduction copy Regular, Italic, Light; body headers Bold; body Regular; emphasis Italic; notations in all caps, slightly tracked, Regular or Medium, for header or footer copy, callouts and eyebrows. Ubuntu Regular is the default weight at every level; Light when Regular looks too heavy.

## Supporting elements

- Icons (page 75): simple line-art, rounded corners and tips, single colourway with the best contrast; the progress-bar gradient inside the lines for an active state or interactive feature.
- Infographics (page 74): clear typography and the full palette to distinguish data sets; large figures in Light; concentric rings and gradient bars on Dark Blue or light grey.
- Layout principle (page 53): balance blue with clean white space; a hint of blue is enough to own the colour.
- Logo: the Capgemini wordmark with the spade; not used inside the product screens except where the brand book's co-branding rules apply. KanopAI needs its own wordmark set in Ubuntu; to decide.
