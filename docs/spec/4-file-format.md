## 4. The program file format

A program file is FUNDAMENTAL source text itself, imported and exported verbatim. There is no wrapper format around it: no header, no metadata, no encoding of the text into anything else. What is on the device as definitions is what the file holds, and a file written by hand in any text editor is a program file if this section accepts it. On the reference machine this role belonged to the cassette interface; here it belongs to files.

### 4.1 What a program file is

A program file is a text file whose whole content is a program in the sense of 3.3: a sequence of definitions (3.4) and comments, in any order, with blank lines allowed. Its file name carries the extension `.fundamental`. Its lines end with the newline character (LF), and a reader accepts exactly what the reader of section 3 accepts, the carriage returns of 3.2 included - a file that the section 3 reader rejects is not a program file.

### 4.2 Saving

Saving writes the definitions currently entered on the device:

- the definitions in entry order, one per line, each in the form in which it is held - the source text as entered in DEF (5.5) or as loaded (4.3), letter case and comments as they stand, never rewritten to the canonical uppercase form of 3.2 (that form is how the language reads a definition, not how the device holds it; 4.4) - with a newline after the last line as after every other;
- nothing else: no heading, no count, no ending mark.

The standard prelude (3.8) is never written. It is part of the machine, not of the program, and every load finds it already in place. A device holding no entered definitions saves an empty file, which is a valid program file (4.3).

### 4.3 Loading

Loading a program file replaces the entered definitions with the file's definitions, wholesale, as a cassette load replaced the reference machine's memory:

- The file is checked whole before anything changes. A text error (3.7) or an entry error (3.7) anywhere in it rejects the file: nothing is loaded, the device keeps its previous definitions, and the error is shown in the display form of section 5. Dictionary errors are not checked at load; they are reported when an evaluation reaches the definition, exactly as for definitions entered in DEF (5.5).
- The prelude stays underneath the loaded definitions, and a file may redefine a prelude name like any entered definition (3.6).
- A file holding no definitions - empty, or comments only - is valid: loading it clears the entered definitions back to the prelude alone.
- A successful load clears the RESERVE assignments (5.6), which named definitions of the previous dictionary, and the display shows `LOADED <n> DEFINITIONS` (for one definition, `LOADED 1 DEFINITION`).
- Loading is an operation of the shell around the device, like the inspector (5.7): the user picks the file in the shell, and no key on the device performs it. The check itself is the core's: the shell passes the file's text to the core, which answers with the definition count or the error line, and only on success does the shell replace the definitions it holds.

### 4.4 The round trip

Two properties hold for every program, and the test suites check both:

- Save, load, evaluate: a program saved from the device and loaded back - into the same device or a fresh one - evaluates exactly as it did before saving.
- Save, load, save: the second save is the same text as the first. Definitions are held as source text, so a loaded file's text, comments included, is what a later save writes; definitions entered in DEF after a load are appended in entry order.

### 4.5 The program library

The shell bundles a small library of preset programs, presented as listings in the manner of a magazine's program pages: each entry shows its title, a line about what it computes, the listing itself, and an expression to try after loading. A preset is a program file in the sense of 4.1 - the library's texts are the sample programs of the core's own suite, held once, in the core's samples directory - and loading one is the load of 4.3, through the same core check, with the same display report. The library is read-only: loading copies a preset into the device, where it can be added to and redefined like anything entered in DEF, but the library itself is not edited from the shell.
