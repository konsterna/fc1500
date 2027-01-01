{-# LANGUAGE OverloadedStrings #-}

-- | The device operations of SPEC 5.4 to 5.6 over source
-- text: entering one definition, checking a name for RESERVE,
-- and evaluating an expression against the entered dictionary.
module SessionSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Session (checkDefinition, checkName, checkProgram, evaluateExpression)
import Test.Hspec (Spec, describe, it, shouldBe, shouldSatisfy)

isTextError :: Either Text a -> Bool
isTextError (Left message) = "TEXT ERROR" `Text.isPrefixOf` message
isTextError (Right _) = False

spec :: Spec
spec = do
  describe "checkDefinition" $ do
    it "accepts a DEF and returns its name" $ do
      checkDefinition "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"
        `shouldBe` Right "FACT"

    it "accepts a LET and returns its name" $ do
      checkDefinition "LET X = 40 + 2" `shouldBe` Right "X"

    it "accepts a definition that replaces a prelude name" $ do
      checkDefinition "DEF LENGTH(XS) = 0" `shouldBe` Right "LENGTH"

    it "rejects a built-in name with the entry error" $ do
      checkDefinition "DEF CONS(A, B) = A"
        `shouldBe` Left "ERROR: BUILT-IN NAME CONS"

    it "rejects a repeated parameter with the entry error" $ do
      checkDefinition "DEF F(X, X) = X"
        `shouldBe` Left "ERROR: REPEATED PARAMETER X IN F"

    it "rejects a line that is not one definition" $ do
      checkDefinition "" `shouldBe` Left "ERROR: NO DEFINITION"
      checkDefinition "DEF F(X) = X\nDEF G(X) = X"
        `shouldBe` Left "ERROR: ONE DEFINITION AT A TIME"

    it "rejects a malformed definition with the text error" $ do
      checkDefinition "DEF F(X) =" `shouldSatisfy` isTextError

  describe "evaluateExpression" $ do
    it "evaluates against the prelude alone" $ do
      evaluateExpression "" "1 + 2" `shouldBe` Right "3"
      evaluateExpression "" "LENGTH(CONS(1, CONS(2, NIL)))" `shouldBe` Right "2"

    it "evaluates against definitions entered in DEF" $ do
      evaluateExpression
        "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"
        "FACT(5)"
        `shouldBe` Right "120"

    it "displays list and pair results in the display notation" $ do
      evaluateExpression "" "CONS(1, CONS(2, NIL))" `shouldBe` Right "(1 2)"
      evaluateExpression "" "CONS(1, 2)" `shouldBe` Right "(1 . 2)"

    it "displays a boolean result in the canonical form" $ do
      evaluateExpression "" "1 < 2" `shouldBe` Right "TRUE"
      -- A closure can never be a FUNDAMENTAL result: a DEF
      -- name used as a value is a dictionary error (3.7), so
      -- no expression denotes one. The display of a closure
      -- is exercised at the readback level (DisplaySpec).

    it "reports dictionary errors in display words" $ do
      evaluateExpression "" "FACT(5)"
        `shouldBe` Left "ERROR: UNDEFINED NAME FACT"
      evaluateExpression "" "LENGTH"
        `shouldBe` Left "ERROR: LENGTH IS A FUNCTION"

    it "reports machine faults in display words" $ do
      evaluateExpression "" "1 / 0" `shouldBe` Left "ERROR: DIVISION BY ZERO"
      evaluateExpression "" "TRUE + 1" `shouldBe` Left "ERROR: NOT AN INTEGER"
      evaluateExpression "" "IF 1 THEN 2 ELSE 3"
        `shouldBe` Left "ERROR: NOT A BOOLEAN"
      evaluateExpression "" "HEAD(5)"
        `shouldBe` Left "ERROR: HEAD OF A NON-PAIR"

    it "reports a malformed expression with the text error" $ do
      evaluateExpression "" "1 +" `shouldSatisfy` isTextError

  describe "checkProgram" $ do
    it "counts the definitions of a program file (4.3)" $ do
      checkProgram "DEF F(X) = X\nLET Y = 3\nDEF G(A, B) = A + B"
        `shouldBe` Right 3
      checkProgram "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"
        `shouldBe` Right 1

    it "accepts comments and blank lines between definitions" $ do
      checkProgram "REM A HEADING\n\nDEF F(X) = X\nREM DONE\n"
        `shouldBe` Right 1

    it "accepts an empty file and a comments-only file (4.3)" $ do
      checkProgram "" `shouldBe` Right 0
      checkProgram "REM NOTHING HERE\n" `shouldBe` Right 0

    it "does not check dictionary errors at load (4.3)" $ do
      checkProgram "DEF F(X) = MISSING(X)" `shouldBe` Right 1
      checkProgram "DEF F(X) = X\nDEF F(X) = X + 1" `shouldBe` Right 2

    it "rejects a text error anywhere in the file" $ do
      checkProgram "DEF F(X) = X\nDEF G(X) =" `shouldSatisfy` isTextError

    it "rejects an entry error anywhere in the file" $ do
      checkProgram "DEF F(X) = X\nDEF CONS(A, B) = A"
        `shouldBe` Left "ERROR: BUILT-IN NAME CONS"
      checkProgram "DEF F(X, X) = X"
        `shouldBe` Left "ERROR: REPEATED PARAMETER X IN F"

    it "round trip: definitions from a file evaluate as entered (4.4)" $ do
      let program = "REM SAVED PROGRAM\nDEF DOUBLE(N) = N * 2\nLET BASE = 21"
      checkProgram program `shouldBe` Right 2
      evaluateExpression program "DOUBLE(BASE)" `shouldBe` Right "42"

  describe "checkName" $ do
    it "accepts prelude and entered names, functions included" $ do
      checkName "" "LENGTH" `shouldBe` Right ()
      checkName "DEF FACT(N) = N" "FACT" `shouldBe` Right ()
      checkName "LET X = 5" "X" `shouldBe` Right ()
      checkName "" "CONS" `shouldBe` Right ()

    it "rejects an undefined name" $ do
      checkName "" "FACT" `shouldBe` Left "ERROR: UNDEFINED NAME FACT"
