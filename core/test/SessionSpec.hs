{-# LANGUAGE OverloadedStrings #-}

-- | The device operations of SPEC 5.4 to 5.6 over source
-- text: entering one definition, checking a name for RESERVE,
-- and evaluating an expression against the entered dictionary.
module SessionSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Machine (Config (..), SoundEvent (..), defaultConfig, expandedConfig)
import Fc1500.Session (RunResult (..), checkDefinition, checkName, checkProgram, evaluateExpression, evaluateRun)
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
      evaluateExpression defaultConfig "" "1 + 2" `shouldBe` Right "3"
      evaluateExpression defaultConfig "" "LENGTH(CONS(1, CONS(2, NIL)))" `shouldBe` Right "2"

    it "evaluates against definitions entered in DEF" $ do
      evaluateExpression
        defaultConfig
        "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"
        "FACT(5)"
        `shouldBe` Right "120"

    it "displays list and pair results in the display notation" $ do
      evaluateExpression defaultConfig "" "CONS(1, CONS(2, NIL))" `shouldBe` Right "(1 2)"
      evaluateExpression defaultConfig "" "CONS(1, 2)" `shouldBe` Right "(1 . 2)"

    it "displays a boolean result in the canonical form" $ do
      evaluateExpression defaultConfig "" "1 < 2" `shouldBe` Right "TRUE"
      -- A closure can never be a FUNDAMENTAL result: a DEF
      -- name used as a value is a dictionary error (3.7), so
      -- no expression denotes one. The display of a closure
      -- is exercised at the readback level (DisplaySpec).

    it "reports dictionary errors in display words" $ do
      evaluateExpression defaultConfig "" "FACT(5)"
        `shouldBe` Left "ERROR: UNDEFINED NAME FACT"
      evaluateExpression defaultConfig "" "LENGTH"
        `shouldBe` Left "ERROR: LENGTH IS A FUNCTION"

    it "reports machine faults in display words" $ do
      evaluateExpression defaultConfig "" "1 / 0" `shouldBe` Left "ERROR: DIVISION BY ZERO"
      evaluateExpression defaultConfig "" "TRUE + 1" `shouldBe` Left "ERROR: NOT AN INTEGER"
      evaluateExpression defaultConfig "" "IF 1 THEN 2 ELSE 3"
        `shouldBe` Left "ERROR: NOT A BOOLEAN"
      evaluateExpression defaultConfig "" "HEAD(5)"
        `shouldBe` Left "ERROR: HEAD OF A NON-PAIR"

    it "reports a malformed expression with the text error" $ do
      evaluateExpression defaultConfig "" "1 +" `shouldSatisfy` isTextError

    it "runs out of heap under the default budget and succeeds under the expansion module (5.8)" $ do
      let build = "DEF BUILD(N) = IF N = 0 THEN NIL ELSE CONS(N, BUILD(N - 1))"
      evaluateExpression defaultConfig build "LENGTH(BUILD(800))"
        `shouldBe` Left "ERROR: HEAP FULL"
      evaluateExpression expandedConfig build "LENGTH(BUILD(800))"
        `shouldBe` Right "800"
      evaluateExpression defaultConfig build "LENGTH(BUILD(10))" `shouldBe` Right "10"
      evaluateExpression expandedConfig build "LENGTH(BUILD(10))" `shouldBe` Right "10"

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
      evaluateExpression defaultConfig program "DOUBLE(BASE)" `shouldBe` Right "42"

  describe "checkName" $ do
    it "accepts prelude and entered names, functions included" $ do
      checkName "" "LENGTH" `shouldBe` Right ()
      checkName "DEF FACT(N) = N" "FACT" `shouldBe` Right ()
      checkName "LET X = 5" "X" `shouldBe` Right ()
      checkName "" "CONS" `shouldBe` Right ()

    it "rejects an undefined name" $ do
      checkName "" "FACT" `shouldBe` Left "ERROR: UNDEFINED NAME FACT"

  describe "TIME" $ do
    it "evaluates to the run's clock reading" $ do
      evaluateExpression (defaultConfig {configClock = 45296}) "" "TIME"
        `shouldBe` Right "45296"

    it "is fixed throughout one evaluation" $ do
      evaluateExpression (defaultConfig {configClock = 100}) "" "TIME = TIME"
        `shouldBe` Right "TRUE"

    it "is an integer like any other" $ do
      evaluateExpression (defaultConfig {configClock = 45296}) "" "TIME / 3600"
        `shouldBe` Right "12"
      evaluateExpression (defaultConfig {configClock = 45296}) "" "TIME MOD 3600"
        `shouldBe` Right "2096"

    it "can be named inside a definition body" $ do
      evaluateExpression (defaultConfig {configClock = 60}) "DEF NOW(X) = TIME + X" "NOW(1)"
        `shouldBe` Right "61"

    it "cannot be applied" $ do
      evaluateExpression defaultConfig "" "TIME(1)"
        `shouldBe` Left "ERROR: TIME IS NOT A FUNCTION"

    it "cannot be defined or taken as a parameter" $ do
      checkDefinition "DEF TIME(X) = X" `shouldBe` Left "ERROR: BUILT-IN NAME TIME"
      checkDefinition "LET TIME = 1" `shouldBe` Left "ERROR: BUILT-IN NAME TIME"
      checkDefinition "DEF F(TIME) = 1" `shouldBe` Left "ERROR: BUILT-IN NAME TIME"

    it "can be checked as a name for RESERVE, as CONS can" $ do
      checkName "" "TIME" `shouldBe` Right ()

  describe "BEEP" $ do
    it "evaluates to NIL and records the event" $ do
      evaluateRun defaultConfig "" "BEEP(440, 250)"
        `shouldBe` Right (RunResult "NIL" [SoundEvent 440 250] Nothing)

    it "records events in order across a compound expression" $ do
      evaluateRun defaultConfig "" "BEEP(440, 250) = BEEP(880, 500)"
        `shouldBe` Right (RunResult "TRUE" [SoundEvent 440 250, SoundEvent 880 500] Nothing)

    it "reports a non-integer argument as the machine fault" $ do
      evaluateExpression defaultConfig "" "BEEP(TRUE, 250)"
        `shouldBe` Left "ERROR: NOT AN INTEGER"

    it "reports the wrong argument count" $ do
      evaluateExpression defaultConfig "" "BEEP(440)"
        `shouldBe` Left "ERROR: BEEP TAKES 2, GOT 1"

    it "cannot be defined, and cannot be used as a value" $ do
      checkDefinition "DEF BEEP(X) = X" `shouldBe` Left "ERROR: BUILT-IN NAME BEEP"
      evaluateExpression defaultConfig "" "BEEP"
        `shouldBe` Left "ERROR: BEEP IS A FUNCTION"

  describe "SHOW and the prelude's pictures" $ do
    it "shows a picture built by DOT and reports it in the run" $ do
      evaluateRun defaultConfig "" "SHOW(DOT(3, 2))"
        `shouldBe` Right (RunResult "(0 0 8 0 0 0 0)" [] (Just [0, 0, 8, 0, 0, 0, 0]))

    it "evaluates to its argument" $ do
      evaluateExpression defaultConfig "" "LENGTH(SHOW(DOT(0, 0)))"
        `shouldBe` Right "7"

    it "overlays pictures with OVER" $ do
      evaluateExpression defaultConfig "" "OVER(DOT(0, 0), DOT(1, 1))"
        `shouldBe` Right "(1 2 0 0 0 0 0)"

    it "reads dots back with LIT, and the outside of the glass is unlit" $ do
      evaluateExpression defaultConfig "" "LIT(DOT(3, 2), 3, 2)" `shouldBe` Right "TRUE"
      evaluateExpression defaultConfig "" "LIT(DOT(3, 2), 4, 2)" `shouldBe` Right "FALSE"
      evaluateExpression defaultConfig "" "LIT(DOT(3, 2), 200, 2)" `shouldBe` Right "FALSE"

    it "clips a DOT outside the glass to BLANK" $ do
      evaluateExpression defaultConfig "" "DOT(200, 0) = BLANK" `shouldBe` Right "TRUE"
      evaluateExpression defaultConfig "" "DOT(0, 7) = BLANK" `shouldBe` Right "TRUE"

    it "faults on a value that is not a picture" $ do
      evaluateExpression defaultConfig "" "SHOW(5)"
        `shouldBe` Left "ERROR: NOT A PICTURE"

    it "cannot be defined, and cannot be used as a value" $ do
      checkDefinition "DEF SHOW(X) = X" `shouldBe` Left "ERROR: BUILT-IN NAME SHOW"
      evaluateExpression defaultConfig "" "SHOW"
        `shouldBe` Left "ERROR: SHOW IS A FUNCTION"
