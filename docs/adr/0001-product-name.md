# ADR 0001: The product is the FLAT FC-1500, an homage to the SHARP PC-1500

Status: accepted, 2026-12-29.

## Context

The emulator takes the form of a pocket computer: a physical
device with a one-line dot-matrix display, a full keyboard, modes
and peripherals, not a bare language playground in a browser tab.
The form needs a maker and a model name that carry that fiction.

The reference device is the SHARP PC-1500 (1981): a pocket
computer with a 26-character, 156 x 7 dot LCD, a QWERTY keyboard,
a plotter peripheral and a memory expansion module. It is the
device this project pays homage to, in the way the PC-1500's
generation made a real computer fit in a coat pocket.

## Decision

- The maker is **FLAT**, a fictional manufacturer. The name is the
  musical flat sign set against SHARP: insiders read the pun at
  once, and no real company's name or marks are used.
- The model is the **FC-1500**. FC stands for Functional Computer.
  The number keeps the PC-1500's number, with PC (Pocket Computer,
  and in the reference device's era also its programming model)
  replaced by what this machine actually is: a computer whose
  native model of computation is functional.
- The homage is stated openly, in the README and again in the
  1.0.0 release notes. The FC-1500 is presented as a speculative
  device that could have existed, never as a real historical
  product and never as a SHARP product.

## Rejected

- Naming the machine after the language alone. FOUNDATION is a
  weak standalone name: it collides with a major operating-system
  framework, a database, a CSS framework and a famous science
  fiction series, and it says nothing about the device. The
  machine name carries the project; the language lives inside it.
- An invented name with no reference device. The homage is the
  design brief: dimensions, display, modes and peripherals are
  all derived from the PC-1500, and the name should say so.
