{-# LANGUAGE OverloadedStrings #-}

-- | The display texts of the device (SPEC 5.1 and 5.4):
-- values in the notation of 6.2 in the display's uppercase
-- canonical form, and the fixed error lines for text errors,
-- the errors of 3.7 and the machine's faults. The LCD shows
-- exactly these texts, so they are fixed here and pinned by
-- tests, not composed in the shell.
module Fc1500.Display
  ( displayValue,
    displayReadValue,
    displayParseError,
    displayCompileError,
    displayFault,
    displayAsmError,
  )
where

import Data.Char (chr, ord)
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Asm (AsmError (..))
import Fc1500.Compile (CompileError (..))
import Fc1500.Heap (Heap, ReadValue (..), readBack)
import Fc1500.Lang (ParseError (..))
import Fc1500.Machine (Fault (..))
import Fc1500.Value (Value)

-- | A halted value against its final heap, in display form.
displayValue :: Heap -> Value -> Text
displayValue heap value = displayReadValue (readBack heap value)

-- | A read-back value tree in the notation of 6.2: integers
-- in decimal, booleans and nil uppercase, text as a quoted
-- literal, lists in the list notation, an improper pair with
-- a dot, and bracketed words for the opaque values.
displayReadValue :: ReadValue -> Text
displayReadValue value =
  case value of
    RInt number -> Text.pack (show number)
    RBool True -> "TRUE"
    RBool False -> "FALSE"
    RText text -> "\"" <> Text.concatMap escapeChar text <> "\""
    RNil -> "NIL"
    RPair _ _ -> "(" <> displayPair value <> ")"
    RClosure -> "<CLOSURE>"
    RDummy -> "<DUMMY>"
    RDangling -> "<DANGLING>"

-- | The inside of a pair's parentheses: the elements of a
-- proper list separated by spaces, or head, dot and tail
-- for an improper pair.
displayPair :: ReadValue -> Text
displayPair value =
  case value of
    RPair headValue tailValue ->
      case tailValue of
        RNil -> displayReadValue headValue
        RPair _ _ -> displayReadValue headValue <> " " <> displayPair tailValue
        _ -> displayReadValue headValue <> " . " <> displayReadValue tailValue
    _ -> displayReadValue value

-- | Escape one character of a text literal, as in 2.1: the
-- named escapes where they exist, a @\\u@ escape with four
-- uppercase hexadecimal digits for the other characters
-- below U+0020 and for U+007F, the character itself
-- otherwise. (The assembler's canonical form, SPEC 2.5,
-- uses the same rules.)
escapeChar :: Char -> Text
escapeChar char =
  case char of
    '"' -> "\\\""
    '\\' -> "\\\\"
    '\n' -> "\\n"
    '\t' -> "\\t"
    _
      | char < '\x20' || char == '\x7f' ->
          "\\u" <> hex4 (ord char)
      | otherwise -> Text.singleton char
  where
    hex4 number =
      Text.pack
        [ hexDigit (number `div` 4096 `mod` 16),
          hexDigit (number `div` 256 `mod` 16),
          hexDigit (number `div` 16 `mod` 16),
          hexDigit (number `mod` 16)
        ]
    hexDigit digit
      | digit < 10 = chr (ord '0' + digit)
      | otherwise = chr (ord 'A' + digit - 10)

-- | A text error (3.7) in display form: its position, then
-- its message in the display's uppercase canonical form.
displayParseError :: ParseError -> Text
displayParseError (ParseError line column message) =
  "TEXT ERROR "
    <> Text.pack (show line)
    <> ":"
    <> Text.pack (show column)
    <> " "
    <> Text.toUpper message

-- | An entry or dictionary error (3.7) in display form.
displayCompileError :: CompileError -> Text
displayCompileError err =
  case err of
    BuiltinRedefined name -> "ERROR: BUILT-IN NAME " <> name
    RepeatedParameter function parameter ->
      "ERROR: REPEATED PARAMETER " <> parameter <> " IN " <> function
    UndefinedName name -> "ERROR: UNDEFINED NAME " <> name
    WrongArgumentCount name expected given ->
      "ERROR: "
        <> name
        <> " TAKES "
        <> Text.pack (show expected)
        <> ", GOT "
        <> Text.pack (show given)
    FunctionUsedAsValue name -> "ERROR: " <> name <> " IS A FUNCTION"
    ValueAppliedAsFunction name -> "ERROR: " <> name <> " IS NOT A FUNCTION"
    CyclicDefinitions names ->
      "ERROR: CYCLIC DEFINITIONS " <> Text.intercalate ", " names

-- | A machine fault (1.4) in display form. The faults a
-- FUNDAMENTAL program can meet come first; the rest are
-- machine-internal (they cannot arise from compiled
-- FUNDAMENTAL) and are rendered for totality.
displayFault :: Fault -> Text
displayFault fault =
  case fault of
    DivisionByZero -> "ERROR: DIVISION BY ZERO"
    CellBudgetExhausted -> "ERROR: HEAP FULL"
    StepBudgetExhausted -> "ERROR: STEP BUDGET EXHAUSTED"
    CarOfNonPair _ -> "ERROR: HEAD OF A NON-PAIR"
    CdrOfNonPair _ -> "ERROR: TAIL OF A NON-PAIR"
    NotAnInteger _ _ -> "ERROR: NOT AN INTEGER"
    NotABoolean _ -> "ERROR: NOT A BOOLEAN"
    NotAPicture _ -> "ERROR: NOT A PICTURE"
    AppliedNonClosure _ -> "ERROR: NOT A FUNCTION"
    StackUnderflow _ -> "ERROR: STACK UNDERFLOW"
    EnvironmentIndexOutOfRange _ -> "ERROR: ENVIRONMENT FAULT"
    NonLiteralConstant _ -> "ERROR: NON-LITERAL CONSTANT"
    RapWithoutDummy -> "ERROR: RECURSION FAULT"
    JoinWithoutControlFrame -> "ERROR: JOIN FAULT"
    ReturnInsideBranch -> "ERROR: RETURN IN BRANCH"
    MissingJoin -> "ERROR: MISSING JOIN"
    HaltWithEmptyStack -> "ERROR: EMPTY STACK"

-- | An assembler error (SPEC 2.6) as the inspector's line:
-- the line it was found on, then its words. The one error
-- without a line, a cyclic block reference, stands alone.
displayAsmError :: AsmError -> Text
displayAsmError err =
  case err of
    CyclicReference label -> "ASSEMBLY ERROR: CYCLIC REFERENCE " <> label
    _ -> "ASSEMBLY ERROR LINE " <> Text.pack (show (asmErrorLine err)) <> ": " <> asmErrorWords err
  where
    asmErrorLine e =
      case e of
        UnknownMnemonic line _ -> line
        WrongArity line _ _ _ -> line
        BadInteger line _ -> line
        NegativeIndex line _ -> line
        UnterminatedString line -> line
        BadEscape line _ -> line
        BadUnicodeEscape line _ -> line
        MalformedLiteral line _ -> line
        BadLabel line _ -> line
        DuplicateLabel line _ -> line
        UndefinedLabel line _ -> line
        CyclicReference _ -> 0
    asmErrorWords e =
      case e of
        UnknownMnemonic _ mnemonic -> "UNKNOWN MNEMONIC " <> mnemonic
        WrongArity _ mnemonic expected actual ->
          mnemonic <> " TAKES " <> Text.pack (show expected) <> ", GOT " <> Text.pack (show actual)
        BadInteger _ token -> "NOT AN INTEGER " <> token
        NegativeIndex _ index -> "NEGATIVE INDEX " <> Text.pack (show index)
        UnterminatedString _ -> "UNTERMINATED TEXT"
        BadEscape _ char -> "BAD ESCAPE \\" <> Text.singleton char
        BadUnicodeEscape _ token -> "BAD UNICODE ESCAPE " <> token
        MalformedLiteral _ token -> "MALFORMED LITERAL " <> token
        BadLabel _ token -> "BAD LABEL " <> token
        DuplicateLabel _ token -> "DUPLICATE LABEL " <> token
        UndefinedLabel _ token -> "UNDEFINED LABEL " <> token
        CyclicReference label -> "CYCLIC REFERENCE " <> label
