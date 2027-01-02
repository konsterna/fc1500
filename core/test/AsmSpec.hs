{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the functional assembler and disassembler (SPEC
-- section 2). The worked examples of SPEC 2.7 are assembled and
-- run here, so the specification's listings are verified, not
-- merely printed.
module AsmSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Data.Maybe (listToMaybe)
import Fc1500.Asm
  ( AsmError (..),
    DisasmError (..),
    assemble,
    assembleBlocks,
    disassemble,
  )
import Fc1500.Machine (Outcome (..), defaultConfig, runMachine)
import Fc1500.Value (Addr (..), Instruction (..), Value (..))
import Test.Hspec (Spec, describe, expectationFailure, it, shouldBe)
import Test.QuickCheck
  ( Gen,
    Property,
    choose,
    counterexample,
    elements,
    forAll,
    frequency,
    listOf,
    property,
    resize,
    sized,
    (===),
  )

-- | The value a text halts with; an assembly error or a fault
-- is returned as a sentinel that no expectation in this suite
-- uses, so a failing program fails its test by mismatch, not
-- by exception (the same trick as MachineSpec).
haltedText :: Text -> Value
haltedText text =
  case assemble text of
    Right code ->
      case runMachine defaultConfig code of
        Halted value _ _ _ _ _ -> value
        Faulted _ -> VText "<faulted>"
    Left _ -> VText "<assembly error>"

spec :: Spec
spec = do
  describe "assembleBlocks" $ do
    it "names the main block and every labeled block, with the main block's code first" $ do
      let source =
            "LDF body\n\
            \STOP\n\
            \\n\
            \body:\n\
            \  LDC 1\n\
            \  RTN\n"
      fmap (map fst) (assembleBlocks source)
        `shouldBe` Right ["main", "body"]
      fmap listToMaybe (assembleBlocks source)
        `shouldBe` fmap (Just . ("main",)) (assemble source)
    it "reports the same errors as assemble" $ do
      assembleBlocks "LDF nowhere\nSTOP\n"
        `shouldBe` Left (UndefinedLabel 1 "nowhere")

  describe "assembling the SPEC 2.7 examples" $ do
    it "runs the arithmetic example" $ do
      haltedText "LDC 40\nLDC 2\nADD\nSTOP\n" `shouldBe` VInt 42

    it "runs the factorial example" $ do
      haltedText factorialText `shouldBe` VInt 120

    it "runs the list sum example" $ do
      haltedText sumText `shouldBe` VInt 6

  describe "assembler forms" $ do
    it "assembles every literal form" $ do
      assemble "LDC -12\nLDC true\nLDC false\nLDC nil\nLDC \"a\\n\\u0041\"\nSTOP\n"
        `shouldBe` Right
          [ Ldc (VInt (-12)),
            Ldc (VBool True),
            Ldc (VBool False),
            Ldc VNil,
            Ldc (VText "a\nA"),
            Stop
          ]

    it "ignores comments, blank lines and carriage returns" $ do
      assemble "; a comment\r\n\r\nLDC 1 ; trailing\r\nSTOP\r\n"
        `shouldBe` Right [Ldc (VInt 1), Stop]

    it "assembles and disassembles TIME" $ do
      assemble "TIME\nSTOP\n" `shouldBe` Right [Time, Stop]
      disassemble [Time, Stop] `shouldBe` Right "TIME\nSTOP\n"

    it "assembles and disassembles BEEP" $ do
      assemble "BEEP\nSTOP\n" `shouldBe` Right [Beep, Stop]
      disassemble [Beep, Stop] `shouldBe` Right "BEEP\nSTOP\n"

    it "assembles and disassembles SHOW" $ do
      assemble "SHOW\nSTOP\n" `shouldBe` Right [Show, Stop]
      disassemble [Show, Stop] `shouldBe` Right "SHOW\nSTOP\n"

    it "shares a block named by two LDF instructions" $ do
      let text =
            "LDF b\nLDF b\nSTOP\n\nb:\n  LDC 1\n  RTN\n"
          body = [Ldc (VInt 1), Rtn]
      assemble text `shouldBe` Right [Ldf body, Ldf body, Stop]

  describe "assembly errors" $ do
    it "rejects an unknown mnemonic" $ do
      assemble "LDC 1\nFROB\n" `shouldBe` Left (UnknownMnemonic 2 "FROB")

    it "rejects the wrong number of operands" $ do
      assemble "ADD 3\n" `shouldBe` Left (WrongArity 1 "ADD" 0 1)
      assemble "SEL only\n" `shouldBe` Left (WrongArity 1 "SEL" 2 1)

    it "rejects a malformed integer and a negative index" $ do
      assemble "LD x\n" `shouldBe` Left (BadInteger 1 "x")
      assemble "LD -1\n" `shouldBe` Left (NegativeIndex 1 (-1))

    it "rejects a malformed literal" $ do
      assemble "LDC foo\n" `shouldBe` Left (MalformedLiteral 1 "foo")

    it "rejects an unterminated text literal" $ do
      assemble "LDC \"abc\n" `shouldBe` Left (UnterminatedString 1)

    it "rejects a bad escape and a bad unicode escape" $ do
      assemble "LDC \"a\\qb\"\n" `shouldBe` Left (BadEscape 1 'q')
      assemble "LDC \"a\\u12G4\"\n" `shouldBe` Left (BadUnicodeEscape 1 "12G4")

    it "rejects a malformed label operand" $ do
      assemble "LDF 3\n" `shouldBe` Left (BadLabel 1 "3")

    it "rejects a duplicate label" $ do
      assemble "LDF a\nSTOP\n\na:\n  RTN\n\na:\n  RTN\n"
        `shouldBe` Left (DuplicateLabel 7 "a")

    it "rejects an undefined label" $ do
      assemble "LDF missing\nSTOP\n" `shouldBe` Left (UndefinedLabel 1 "missing")

    it "rejects a cyclic block reference" $ do
      assemble "LDF a\nSTOP\n\na:\n  LDF a\n  RTN\n"
        `shouldBe` Left (CyclicReference "a")

  describe "disassembler" $ do
    it "prints the factorial program in canonical form" $ do
      case assemble factorialText of
        Left err -> expectationFailure ("assembly failed: " <> show err)
        Right code -> disassemble code `shouldBe` Right factorialCanonical

    it "rejects a non-literal LDC constant" $ do
      disassemble [Ldc (VPair (Addr 0)), Stop]
        `shouldBe` Left (NonLiteralConstant (VPair (Addr 0)))

  describe "round trips" $ do
    it "assembles the disassembly of a generated program back to the program"
      propertyRoundTrip

    it "canonicalizes its own canonical form"
      propertyCanonical

-- | The factorial listing of SPEC 2.7, verbatim.
factorialText :: Text
factorialText =
  Text.unlines
    [ "DUM",
      "LDC 5",
      "LDF fact",
      "RAP",
      "STOP",
      "",
      "fact:",
      "  LD 0",
      "  LDC 0",
      "  EQ",
      "  SEL done recurse",
      "  RTN",
      "",
      "done:",
      "  LDC 1",
      "  JOIN",
      "",
      "recurse:",
      "  LD 0",
      "  LD 0",
      "  LDC 1",
      "  SUB",
      "  LD 1",
      "  AP",
      "  MUL",
      "  JOIN"
    ]

-- | The canonical form of the factorial program: blocks are
-- renamed in first-needed order and indented by two spaces.
factorialCanonical :: Text
factorialCanonical =
  Text.unlines
    [ "DUM",
      "LDC 5",
      "LDF b1",
      "RAP",
      "STOP",
      "",
      "b1:",
      "  LD 0",
      "  LDC 0",
      "  EQ",
      "  SEL b2 b3",
      "  RTN",
      "",
      "b2:",
      "  LDC 1",
      "  JOIN",
      "",
      "b3:",
      "  LD 0",
      "  LD 0",
      "  LDC 1",
      "  SUB",
      "  LD 1",
      "  AP",
      "  MUL",
      "  JOIN"
    ]

-- | The list sum listing of SPEC 2.7, verbatim.
sumText :: Text
sumText =
  Text.unlines
    [ "DUM",
      "LDC nil",
      "LDC 3",
      "CONS",
      "LDC 2",
      "CONS",
      "LDC 1",
      "CONS",
      "LDF sum",
      "RAP",
      "STOP",
      "",
      "sum:",
      "  LD 0",
      "  ATOM",
      "  SEL empty rest",
      "  RTN",
      "",
      "empty:",
      "  LDC 0",
      "  JOIN",
      "",
      "rest:",
      "  LD 0",
      "  CDR",
      "  LD 1",
      "  AP",
      "  LD 0",
      "  CAR",
      "  ADD",
      "  JOIN"
    ]

-- Generators for the round-trip properties. Programs are
-- generated over the representable subset: LDC constants are
-- literals, and block structure is a finite tree of code lists.

genLiteral :: Gen Value
genLiteral =
  frequency
    [ (3, VInt <$> choose (-1000, 1000)),
      (1, VBool <$> elements [True, False]),
      (1, pure VNil),
      (2, VText <$> genText)
    ]

-- | Text over an alphabet chosen to exercise the escapes:
-- quotes, backslashes, the named control escapes, other
-- control characters, DEL and non-ASCII characters.
genText :: Gen Text
genText =
  Text.pack
    <$> listOf
      ( elements
          "ab \n\t\"\\\SOH\DEL\233\12513"
      )

genCode :: Gen [Instruction]
genCode = sized $ \size -> resize (min size 6) (listOf (genInstruction 3))

genInstruction :: Int -> Gen Instruction
genInstruction depth =
  frequency $
    [ (4, Ldc <$> genLiteral),
      (2, Ld <$> choose (0, 5)),
      (6, elements nullary)
    ]
      <> [(2, Ldf <$> genCodeAt (depth - 1)) | depth > 0]
      <> [ (1, Sel <$> genCodeAt (depth - 1) <*> genCodeAt (depth - 1))
           | depth > 0
         ]
  where
    genCodeAt d = resize 4 (listOf (genInstruction d))
    nullary =
      [ Dum,
        Ap,
        Rap,
        Rtn,
        Join,
        Add,
        Sub,
        Mul,
        Div,
        Rem,
        Eq,
        Lt,
        Gt,
        Cons,
        Car,
        Cdr,
        Atom,
        Stop
      ]

propertyRoundTrip :: Property
propertyRoundTrip =
  forAll genCode $ \code ->
    case disassemble code of
      Right text -> assemble text === Right code
      Left err -> counterexample (show err) (property False)

propertyCanonical :: Property
propertyCanonical =
  forAll genCode $ \code ->
    case disassemble code of
      Right text ->
        case assemble text of
          Right code' -> disassemble code' === Right text
          Left err -> counterexample (show err) (property False)
      Left err -> counterexample (show err) (property False)
