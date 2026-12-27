# WikiTree Publisher

## 2.3.2

- Corrected mapped date status values (about, before, etc.)

## 2.3.1

- Added fallback handling for browser font registration and image text wrapping failures.
- Added French and Swedish language support.

## 2.3.0

- Added multilingual support for the Publisher interface and generated publication content.

## 2.2.1

- Enhanced pedigree charts with marriage dates and separate lines for birth, marriage, and death dates.

## 2.2.0

- Added elapsed time indicators for individual publication processing stages.
- Added marriage end dates to generated genealogical summaries when available.
- Improved marriage ordering to display marriages chronologically.
- Introduced a two-column Table of Contents to reduce whitespace and pages in larger publications.

## 2.1.0

- Introduced a publication progress modal with individual processing stages, completion indicators, and elapsed time.
- Moved publication layout and document generation into a background Web Worker to improve interface responsiveness.
- Added cancellation support during PDF and Word generation.
- Changed document generation to sequential processing to reduce peak memory demand.
- Added progress reporting for marriage and spouse information retrieval.

## 2.0.4

- Corrected colon indentation and nested list formatting.
- Expanded the About This Publication section with source and citation guidance, the starting profile URL, and compiler identification.
- Improved the About This Publication page layout with full-width content and dynamic bottom alignment.
- Introduced a two-column Index of People with hanging indents and automatic pagination.
- Standardized source code formatting and added file-level documentation, copyright, and Apache 2.0 license notices to improve readability and maintainability.

## 2.0.3

- Improved Ahnentafel handling of pedigree collapse by cross-referencing repeated ancestors rather than duplicating their complete ancestral branches.
- Corrected excessive memory consumption during Ahnentafel publication generation caused by repeated ancestral branch expansion.

## 2.0.2

- Moved all application JavaScript, stylesheets, fonts, and PDF preview worker resources to the pinned GitHub CDN release to prevent WikiTree Apps Server WAF challenges from interrupting application operation.
- Extended release integrity verification to all application runtime assets.

## 2.0.1

- Added diagnostic logging for application initialization, profile retrieval, font loading, and publication generation.
- Added automatic CDN fallback for application scripts that cannot be loaded from the WikiTree Apps Server.
- Added integrity verification for application scripts.
- Automated synchronization of the application version number and version history during releases.

## 2.0.0

- Added an option to include actual WikiTree profile biographies and sources instead of generated genealogical summaries.
- Added support for biography images, captions, tables, hyperlinks, and inline citations.
- Updated profile inclusion to respect the authenticated member's WikiTree access permissions.
- Removed application-imposed profile count and processing time limits.
- Improved Word document pagination and page numbering.
- Simplified the Book Settings interface.

## 1.6.0

- Expanded publication font selection to ten typefaces.
- Improved PDF and Word cover formatting and publication notice pagination.
- Improved decorative line rendering in Word documents.
- Improved pagination handling for person headings.
- Removed the automatic field-update prompt when opening Word documents.
- Added a Parent Relationships option for ancestor publications to follow biological parents (the default) or primary parents.

## 1.5.0

- Added Serif (Traditional) and Sans-serif (Modern) font choices. Fixed a font-registration error that could prevent serif PDFs from generating.

## 1.4.4 [G2G Announcement](https://www.wikitree.com/g2g/2115066)

- Replaced the minified bundle with HTML, separate JavaScript files, and a vendor folder (modules were being trapped by WAF).
- Deferred PDF and Word libraries until book generation and the preview library until needed.

## 1.4.3

- Made the login button available without waiting for the book tools. Added explicit errors for failed sign-in checks and book tools that could not load.

## 1.4.2

- Started each generation heading on a new page in Register and Modified Register books. Children listed only with their parents stayed there, without extra blank pages.

## 1.4.1

- Fixed the contents in Register and Modified Register books when the final generation appeared only in its parents' child lists. The contents now point to the page where those children first appear.

## 1.4.0

- Replaced large WikiTree API requests with smaller batches. Removed the fixed generation cap: leave the field blank for all available generations.
- Added cancellation and clear errors for books that exceed export limits, rather than producing a partial book.

## 1.3.0

- Replaced the living-profile checkbox with a privacy notice. Books use information available to the signed-in WikiTree API session, with Unlisted profiles excluded.

## 1.2.0

- Redesigned the cover and added a bottom-aligned publication notice, book-title footers, and page numbering that starts with the genealogy pages.
- Added format-specific contents, a List of Charts, and an Index of People.
- Revised the NEHGS Register layout with family sketches, small-cap names, superscript lineage, and separate columns for child numbers.

## 1.1.0

- Added a cover, an About WikiTree page, and an in-app PDF preview.
- Fixed an error with extra blank pages in pedigree exports.

## 1.0.0

- First Publisher build. Generate a print-ready PDF or editable Word book from an ancestor or descendant branch using signed-in WikiTree account.
- Included Ahnentafel, Pedigree, Register (NEHGS), Modified Register (NGSQ), Henry, and d'Aboville.