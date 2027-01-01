# ADR 0014: The specification is split into one file per section

Status: accepted (2027-01-01)

## Context

The specification lived in a single docs/SPEC.md, which by 0.4.0 had grown to 470 lines (about 40 KB) and was still growing: section 4 was a placeholder waiting for 0.5.0 and sections 5 and 6 had just been added. Checking one section meant loading all of it - a real cost in this repository's AI-assisted workflow, where the specification is consulted constantly, and for any human reader who needs only the machine, the assembly or the language.

## Decision

- docs/SPEC.md is now the index: the title, the version streams and the founding-decision notes, and a list of the sections with links.
- Each section is its own file under docs/spec/, named by its number: 1-machine.md, 2-assembly.md, 3-fundamental.md, 4-file-format.md, 5-device.md, 6-conformance.md. The section files keep their "## N." headings and their text exactly; the split moved text and revised nothing.
- Section numbers are the citation form, as before: a reference to SPEC 3.7 means section 3, subsection 7, now read in docs/spec/3-fundamental.md. New sections are added as new files under docs/spec/ and listed in the index in the same change.

## Consequences

- Consulting a section costs that section alone; the index page is 18 lines.
- The one-file conveniences are gone: there is no single page to print or to search across every section at once. Repository-wide search covers the same ground, and the index keeps the whole specification one click deep.
- Pointers that named docs/SPEC.md as the specification's home (the README, AGENTS.md) now name the index and the section files, so the next reader is not sent to a page that no longer holds the text.
