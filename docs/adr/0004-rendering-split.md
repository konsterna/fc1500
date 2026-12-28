# ADR 0004: Rendering split - LCD and plotter on Canvas, body and keys in SVG

Status: accepted, 2026-12-29.

## Context

The device shell has three visually different parts. The LCD is
a 156 x 7 dot matrix: over a thousand individual dots whose
state changes on every reduction step while a program runs. The
plotter draws free vector output and reduction traces on paper.
The body and keys are fixed device geometry: they must stay
sharp at any size, and the keys are real controls that a
keyboard and assistive technology must be able to reach.

One rendering technology for all three would compromise at
least one of them.

## Decision

- **The LCD is drawn on a Canvas.** Dots are pixels, redrawn
  wholesale per frame; Canvas gives exact dot geometry and
  cheap full redraws without a thousand DOM nodes.
- **The plotter output is drawn on a Canvas**, for the same
  reason: it is a drawing surface (expression trees, traces,
  plotted curves), not a document.
- **The body and the keys are SVG.** Vector geometry keeps the
  device crisp at any scale, and each key is a real element:
  focusable, labelled, and operable from the keyboard, with
  pointer events per key.
- Text that is not part of the device fiction (the inspector
  panel, controls, documentation) is ordinary HTML, outside
  both.

## Rejected

- All Canvas. One bitmap for the whole device would make the
  keys invisible to assistive technology and to keyboard focus,
  and would force hand-rolled hit testing and focus rendering.
- All SVG. The LCD alone would be 1,092 DOM nodes updated per
  step; the plotter's traces would grow the document without
  bound. Both are drawing surfaces, not documents.
- The body as HTML and CSS. Box layout fights the fixed,
  overlapping geometry of a physical device; SVG keeps the
  device one scalable drawing with stable coordinates.
