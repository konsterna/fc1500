{-# LANGUAGE OverloadedStrings #-}

-- | The display texts of SPEC 5.1 and 5.4: values in the
-- notation of 6.2 in the display's uppercase form, and the
-- fixed error lines.
module DisplaySpec (spec) where

import Fc1500.Compile (CompileError (..))
import Fc1500.Display
  ( displayCompileError,
    displayFault,
    displayParseError,
    displayReadValue,
  )
import Fc1500.Heap (ReadValue (..))
import Fc1500.Lang (ParseError (..))
import Fc1500.Machine (Fault (..))
import Fc1500.Value (Instruction (..), Value (..))
import Test.Hspec (Spec, describe, it, shouldBe)

spec :: Spec
spec = do
  describe "displayReadValue" $ do
    it "prints integers in decimal, including negatives" $ do
      displayReadValue (RInt 120) `shouldBe` "120"
      displayReadValue (RInt (-42)) `shouldBe` "-42"

    it "prints booleans and nil in the uppercase canonical form" $ do
      displayReadValue (RBool True) `shouldBe` "TRUE"
      displayReadValue (RBool False) `shouldBe` "FALSE"
      displayReadValue RNil `shouldBe` "NIL"

    it "prints text as a quoted literal with the escapes of 2.1" $ do
      displayReadValue (RText "plain") `shouldBe` "\"plain\""
      displayReadValue (RText "a\"b\\c") `shouldBe` "\"a\\\"b\\\\c\""
      displayReadValue (RText "a\nb") `shouldBe` "\"a\\nb\""

    it "prints a proper list in the list notation" $ do
      displayReadValue (RPair (RInt 1) (RPair (RInt 2) (RPair (RInt 3) RNil)))
        `shouldBe` "(1 2 3)"
      displayReadValue (RPair RNil RNil) `shouldBe` "(NIL)"

    it "prints an improper pair with a dot" $ do
      displayReadValue (RPair (RInt 1) (RInt 2)) `shouldBe` "(1 . 2)"
      displayReadValue (RPair (RPair (RInt 1) RNil) (RInt 2)) `shouldBe` "((1) . 2)"

    it "prints nested lists recursively" $ do
      displayReadValue (RPair (RPair (RInt 1) RNil) RNil) `shouldBe` "((1))"

    it "prints closures, the dummy and dangling references as brackets" $ do
      displayReadValue RClosure `shouldBe` "<CLOSURE>"
      displayReadValue RDummy `shouldBe` "<DUMMY>"
      displayReadValue RDangling `shouldBe` "<DANGLING>"

  describe "displayParseError" $ do
    it "names the position and uppercases the message" $ do
      displayParseError (ParseError 2 5 "expected an expression")
        `shouldBe` "TEXT ERROR 2:5 EXPECTED AN EXPRESSION"

  describe "displayCompileError" $ do
    it "renders each error of 3.7 in its display words" $ do
      displayCompileError (BuiltinRedefined "CONS")
        `shouldBe` "ERROR: BUILT-IN NAME CONS"
      displayCompileError (RepeatedParameter "FACT" "N")
        `shouldBe` "ERROR: REPEATED PARAMETER N IN FACT"
      displayCompileError (UndefinedName "FOO")
        `shouldBe` "ERROR: UNDEFINED NAME FOO"
      displayCompileError (WrongArgumentCount "FACT" 1 2)
        `shouldBe` "ERROR: FACT TAKES 1, GOT 2"
      displayCompileError (FunctionUsedAsValue "FACT")
        `shouldBe` "ERROR: FACT IS A FUNCTION"
      displayCompileError (ValueAppliedAsFunction "X")
        `shouldBe` "ERROR: X IS NOT A FUNCTION"
      displayCompileError (CyclicDefinitions ["A", "B"])
        `shouldBe` "ERROR: CYCLIC DEFINITIONS A, B"

  describe "displayFault" $ do
    it "renders the faults a FUNDAMENTAL program can meet" $ do
      displayFault DivisionByZero `shouldBe` "ERROR: DIVISION BY ZERO"
      displayFault CellBudgetExhausted `shouldBe` "ERROR: HEAP FULL"
      displayFault StepBudgetExhausted `shouldBe` "ERROR: STEP BUDGET EXHAUSTED"
      displayFault (CarOfNonPair (VInt 5)) `shouldBe` "ERROR: HEAD OF A NON-PAIR"
      displayFault (CdrOfNonPair (VInt 5)) `shouldBe` "ERROR: TAIL OF A NON-PAIR"
      displayFault (NotAnInteger Add (VBool True)) `shouldBe` "ERROR: NOT AN INTEGER"
      displayFault (NotABoolean (VInt 1)) `shouldBe` "ERROR: NOT A BOOLEAN"
      displayFault (AppliedNonClosure (VInt 1)) `shouldBe` "ERROR: NOT A FUNCTION"
      displayFault (NotAPicture (VInt 5)) `shouldBe` "ERROR: NOT A PICTURE"

    it "renders the machine-internal faults too" $ do
      displayFault (StackUnderflow Add) `shouldBe` "ERROR: STACK UNDERFLOW"
      displayFault HaltWithEmptyStack `shouldBe` "ERROR: EMPTY STACK"
