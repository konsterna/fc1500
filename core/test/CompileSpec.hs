{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the FUNDAMENTAL compiler (SPEC section 3):
-- entering definitions into the dictionary, the entry and
-- dictionary errors of SPEC 3.7, and end-to-end runs of
-- compiled programs on the machine of SPEC section 1.
module CompileSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Asm (assemble, disassemble)
import Fc1500.Compile
  ( CompileError (..),
    Dictionary,
    compileExpression,
    emptyDictionary,
    enterDefinition,
  )
import Fc1500.Heap (ReadValue (..), readBack)
import Fc1500.Machine
  ( Fault (..),
    Outcome (..),
    defaultConfig,
    runMachine,
  )
import Fc1500.Parse (parseExpression, parseProgram)
import Fc1500.Value (Code, Value (..))
import Test.Hspec (Spec, describe, expectationFailure, it, shouldBe)

-- | Parse a program text and enter every definition into
-- a dictionary; a failure here fails the test outright.
mustDict :: Text -> Dictionary
mustDict source = case parseProgram source of
  Left err -> error ("mustDict: parse failed: " ++ show err)
  Right definitions -> go emptyDictionary definitions
  where
    go dict [] = dict
    go dict (definition : rest) = case enterDefinition dict definition of
      Left err -> error ("mustDict: entry failed: " ++ show err)
      Right dict' -> go dict' rest

-- | Compile a single definition for an entry test.
enter :: Dictionary -> Text -> Either CompileError Dictionary
enter dict source = case parseProgram source of
  Right [definition] -> enterDefinition dict definition
  other -> error ("enter: expected one definition, got " ++ show other)

-- | Compile an expression against a dictionary.
mustCompile :: Dictionary -> Text -> Either CompileError Code
mustCompile dict source = case parseExpression source of
  Left err -> error ("mustCompile: parse failed: " ++ show err)
  Right expr -> compileExpression dict expr

-- | Compile and run an expression; the result is the
-- halted value read back, or a description of what went
-- wrong instead.
eval :: Dictionary -> Text -> Either String ReadValue
eval dict source = case mustCompile dict source of
  Left err -> Left ("compile error: " ++ show err)
  Right code -> case runMachine defaultConfig code of
    Halted value _ _ heap _ _ -> Right (readBack heap value)
    Faulted fault -> Left ("machine fault: " ++ show fault)

-- | Compile and run an expression that must fault, and
-- return the fault.
evalFault :: Dictionary -> Text -> Fault
evalFault dict source = case mustCompile dict source of
  Left err -> error ("evalFault: compile failed: " ++ show err)
  Right code -> case runMachine defaultConfig code of
    Faulted fault -> fault
    Halted value _ _ _ _ _ -> error ("evalFault: halted with " ++ show value)

-- | Compile an expression that must fail to compile, and
-- return the error.
compileErrorOf :: Dictionary -> Text -> CompileError
compileErrorOf dict source = case mustCompile dict source of
  Left err -> err
  Right _ -> error "compileErrorOf: the expression compiled"

samplesDict :: Dictionary
samplesDict =
  mustDict
    "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n\
    \DEF GCD(A, B) = IF B = 0 THEN A ELSE GCD(B, A MOD B)\n\
    \DEF FIB(N) = IF N < 2 THEN N ELSE FIB(N - 1) + FIB(N - 2)\n\
    \DEF BALANCE(B, R, P, M) = IF M = 0 THEN B ELSE BALANCE(B + B * R / 100 - P, R, P, M - 1)\n"

spec :: Spec
spec = do
  describe "enterDefinition" $ do
    it "rejects a definition under a built-in name" $ do
      enter emptyDictionary "DEF CONS(X) = X"
        `shouldBe` Left (BuiltinRedefined "CONS")
      enter emptyDictionary "LET HEAD = 3"
        `shouldBe` Left (BuiltinRedefined "HEAD")

    it "rejects a parameter named as a built-in" $ do
      enter emptyDictionary "DEF F(TAIL) = 1"
        `shouldBe` Left (BuiltinRedefined "TAIL")

    it "rejects a definition under the clock's name, and a parameter of it" $ do
      enter emptyDictionary "DEF TIME(X) = X"
        `shouldBe` Left (BuiltinRedefined "TIME")
      enter emptyDictionary "LET TIME = 1"
        `shouldBe` Left (BuiltinRedefined "TIME")
      enter emptyDictionary "DEF F(TIME) = 1"
        `shouldBe` Left (BuiltinRedefined "TIME")

    it "rejects a repeated parameter" $ do
      enter emptyDictionary "DEF F(X, X) = X"
        `shouldBe` Left (RepeatedParameter "F" "X")

    it "replaces a definition entered under the same name" $ do
      let dict =
            mustDict
              "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n\
              \DEF FACT(N) = N + 100\n"
      eval dict "FACT(5)" `shouldBe` Right (RInt 105)

    it "lets a definition use a definition entered later" $ do
      let dict = mustDict "DEF F(X) = X + A\nLET A = 1\n"
      eval dict "F(1)" `shouldBe` Right (RInt 2)

  describe "compileExpression errors (SPEC 3.7)" $ do
    it "reports an undefined name, bare and applied" $ do
      compileErrorOf emptyDictionary "X" `shouldBe` UndefinedName "X"
      compileErrorOf emptyDictionary "NOSUCH(1)" `shouldBe` UndefinedName "NOSUCH"

    it "reports a DEF name used as a value" $ do
      compileErrorOf samplesDict "FACT" `shouldBe` FunctionUsedAsValue "FACT"
      compileErrorOf samplesDict "CONS" `shouldBe` FunctionUsedAsValue "CONS"

    it "reports a LET name, or a parameter, applied as a function" $ do
      let dict = mustDict "LET A = 1\nDEF F(G) = G(1)\n"
      compileErrorOf dict "A(2)" `shouldBe` ValueAppliedAsFunction "A"
      compileErrorOf dict "F(2)" `shouldBe` ValueAppliedAsFunction "G"

    it "reports a wrong argument count, for definitions and built-ins" $ do
      compileErrorOf samplesDict "FACT(1, 2)"
        `shouldBe` WrongArgumentCount "FACT" 1 2
      compileErrorOf emptyDictionary "CONS(1)"
        `shouldBe` WrongArgumentCount "CONS" 2 1
      compileErrorOf emptyDictionary "HEAD(1, 2)"
        `shouldBe` WrongArgumentCount "HEAD" 1 2

    it "reports a cycle among LET definitions, in reference order" $ do
      let dict = mustDict "LET A = B\nLET B = A\n"
      compileErrorOf dict "A" `shouldBe` CyclicDefinitions ["A", "B"]
      let self = mustDict "LET A = A + 1\n"
      compileErrorOf self "A" `shouldBe` CyclicDefinitions ["A"]

    it "reports an error in a definition the expression reaches" $ do
      let dict = mustDict "DEF BROKEN(X) = NOSUCH(X)\n"
      compileErrorOf dict "BROKEN(1)" `shouldBe` UndefinedName "NOSUCH"

    it "does not report errors in definitions the expression does not reach" $ do
      let dict =
            mustDict
              "DEF BROKEN(X) = NOSUCH(X)\n\
              \LET P = Q\n\
              \LET Q = P\n\
              \DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n"
      eval dict "FACT(5)" `shouldBe` Right (RInt 120)

  describe "compiled programs run (SPEC 3.9 and 3.5/3.6)" $ do
    it "runs the SPEC 3.9 sample programs" $ do
      eval samplesDict "FACT(5)" `shouldBe` Right (RInt 120)
      eval samplesDict "GCD(48, 36)" `shouldBe` Right (RInt 12)
      eval samplesDict "FIB(10)" `shouldBe` Right (RInt 55)
      eval samplesDict "BALANCE(10000, 1, 1000, 3)" `shouldBe` Right (RInt 7272)

    it "evaluates LET definitions at each use, and only then" $ do
      let dict = mustDict "LET X = 10\nLET A = FACT(3)\nDEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n"
      eval dict "X + 5" `shouldBe` Right (RInt 15)
      eval dict "A" `shouldBe` Right (RInt 6)
      let unused = mustDict "LET A = 1 / 0\n"
      eval unused "42" `shouldBe` Right (RInt 42)
      let twice = mustDict "LET A = 2\n"
      eval twice "A * A" `shouldBe` Right (RInt 4)

    it "supports mutual recursion between definitions" $ do
      let dict =
            mustDict
              "DEF EVEN(N) = IF N = 0 THEN TRUE ELSE ODD(N - 1)\n\
              \DEF ODD(N) = IF N = 0 THEN FALSE ELSE EVEN(N - 1)\n"
      eval dict "EVEN(10)" `shouldBe` Right (RBool True)
      eval dict "ODD(10)" `shouldBe` Right (RBool False)

    it "builds and takes apart lists with the built-ins" $ do
      eval emptyDictionary "HEAD(CONS(1, CONS(2, NIL)))" `shouldBe` Right (RInt 1)
      eval emptyDictionary "TAIL(CONS(1, CONS(2, NIL)))"
        `shouldBe` Right (RPair (RInt 2) RNil)
      eval emptyDictionary "CONS(1, NIL)" `shouldBe` Right (RPair (RInt 1) RNil)

    it "evaluates the arithmetic operators with floor division" $ do
      eval emptyDictionary "7 / 2" `shouldBe` Right (RInt 3)
      eval emptyDictionary "-7 / 2" `shouldBe` Right (RInt (-4))
      eval emptyDictionary "7 MOD 2" `shouldBe` Right (RInt 1)
      eval emptyDictionary "-7 MOD 2" `shouldBe` Right (RInt 1)
      eval emptyDictionary "2 * 3 + 4" `shouldBe` Right (RInt 10)

    it "evaluates comparisons, with <= and >= over integers" $ do
      eval emptyDictionary "3 <= 3" `shouldBe` Right (RBool True)
      eval emptyDictionary "4 <= 3" `shouldBe` Right (RBool False)
      eval emptyDictionary "3 >= 4" `shouldBe` Right (RBool False)
      eval emptyDictionary "4 >= 4" `shouldBe` Right (RBool True)
      eval emptyDictionary "1 <> 2" `shouldBe` Right (RBool True)
      eval emptyDictionary "CONS(1, NIL) = CONS(1, NIL)" `shouldBe` Right (RBool True)

    it "evaluates AND and OR eagerly, and NOT" $ do
      eval emptyDictionary "TRUE AND FALSE" `shouldBe` Right (RBool False)
      eval emptyDictionary "TRUE AND TRUE" `shouldBe` Right (RBool True)
      eval emptyDictionary "FALSE OR TRUE" `shouldBe` Right (RBool True)
      eval emptyDictionary "FALSE OR FALSE" `shouldBe` Right (RBool False)
      eval emptyDictionary "NOT TRUE" `shouldBe` Right (RBool False)
      evalFault emptyDictionary "FALSE AND 1 / 0 = 0" `shouldBe` DivisionByZero
      evalFault emptyDictionary "TRUE OR 1 / 0 = 0" `shouldBe` DivisionByZero

    it "faults AND and OR on a non-boolean operand on either side" $ do
      -- SPEC 3.5: an operand that is not a boolean is a machine
      -- fault, on the left as on the right.
      evalFault emptyDictionary "5 AND TRUE" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "5 AND FALSE" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "5 OR TRUE" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "5 OR FALSE" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "TRUE AND 5" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "FALSE OR 5" `shouldBe` NotABoolean (VInt 5)
      evalFault emptyDictionary "NOT 5" `shouldBe` NotABoolean (VInt 5)

    it "evaluates exactly one branch of an IF" $ do
      eval emptyDictionary "IF 1 < 2 THEN 10 ELSE 20" `shouldBe` Right (RInt 10)
      eval emptyDictionary "IF FALSE THEN 1 / 0 ELSE 7" `shouldBe` Right (RInt 7)

    it "handles text values and their equality" $ do
      eval emptyDictionary "\"AB\" = \"AB\"" `shouldBe` Right (RBool True)
      let dict = mustDict "LET S = \"HI\"\n"
      eval dict "S" `shouldBe` Right (RText "HI")

    it "lets a parameter shadow a dictionary name" $ do
      let dict = mustDict "LET X = 100\nDEF F(X) = X + 1\n"
      eval dict "F(1)" `shouldBe` Right (RInt 2)
      eval dict "X" `shouldBe` Right (RInt 100)

    it "nests calls" $ do
      eval samplesDict "FACT(GCD(6, 4))" `shouldBe` Right (RInt 2)

    it "produces code the assembler round-trips" $ do
      case mustCompile samplesDict "FACT(5)" of
        Left err -> expectationFailure ("compile failed: " ++ show err)
        Right code -> case disassemble code of
          Left err -> expectationFailure ("disassemble failed: " ++ show err)
          Right text -> assemble text `shouldBe` Right code

    it "keeps long programs inside the default budgets" $ do
      let dict =
            mustDict
              "DEF COUNT(N) = IF N = 0 THEN 0 ELSE 1 + COUNT(N - 1)\n"
      eval dict (Text.pack ("COUNT(" ++ show (400 :: Int) ++ ")"))
        `shouldBe` Right (RInt 400)
