# ADR 0005: Four independent SemVer streams; 1.0.0 is the specification freeze

Status: accepted, 2026-12-29.

## Context

This repository contains four things that change for different reasons and are consumed by different audiences: the emulator implementation (rebuilt and redeployed freely), the FOUNDATION language specification (other people may implement it), the functional assembly specification (conformance vectors and independent machines depend on it), and the program file format (saved programs outlive any single release).

A single version number for the repository would force false choices: freezing the implementation to protect a file format, or breaking saved programs because the UI shipped a feature.

## Decision

- Four artifacts are versioned independently, each under Semantic Versioning:
  - the **implementation** (the emulator and tools as shipped);
  - the **FOUNDATION language specification** (SPEC section 3);
  - the **assembly specification** (SPEC section 2, including the machine definition in section 1);
  - the **file format** (SPEC section 4).
- **1.0.0 of a specification is its freeze**: from that version on, its compatibility rules apply in full. Before 1.0.0 a specification carries **no compatibility guarantee**: any release may change it, and saved programs or vectors written against an earlier 0.x may need rewriting. This is stated in the SPEC so no user has to infer it.
- The current version of each stream is recorded in the SPEC header, and a release states which streams it moves. Milestone names (0.1.0, 0.2.0, ...) are the implementation stream's versions.
- The file format stream is expected to move slowest: it is FOUNDATION source text (ADR 0003), so it changes only when the language's textual syntax changes incompatibly.

## Rejected

- One repository version. Simple, and wrong in both directions: it would either hold the implementation hostage to the specifications or silently break the specifications' promises when the implementation ships.
- Calendar versioning or date-stamped specifications. The numbers must express compatibility, not chronology; SemVer is the vocabulary the audiences already read.

## Amendment (2026-12-31): exception record

The shared releasing rule in konsterna/muse-dev-rules states that the version in the package manifest, the git tag, and the package name must agree. This project's four-stream versioning is a recorded exception to that rule, kept deliberately:

- **Reason.** The four streams have different audiences and change for different reasons (the Decision above); a single number would misstate at least three of them.
- **How the rule is met for the implementation stream.** Milestone names are the implementation stream's versions (the Decision above) and the release tag names the milestone, so the manifests track the implementation stream: core/fc1500-core.cabal and web/package.json carry the current implementation version. They lagged at 0.1.0 while the implementation stream stood at 0.2.0; the change that adds this record corrects them.
- **Mitigation.** The SPEC header records the current version of every stream, so a reader can map a release to the stream versions it contains, and release notes state which streams a release moves.
- **Owner.** The repository owner.
- **Review trigger.** The exception is re-examined at the 1.0.0 specification freeze, when every stream reaches a compatibility-bearing version.
