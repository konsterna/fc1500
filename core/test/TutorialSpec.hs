{-# LANGUAGE OverloadedStrings #-}

-- | The worked examples of the getting-started tutorial
-- (docs/tutorial.md): every result the tutorial prints for
-- an expression is checked here, end to end through the
-- session operations the device itself uses, so the
-- document cannot drift from the machine.
module TutorialSpec (spec) where

import Data.Text (Text)
import Fc1500.Machine (defaultConfig)
import Fc1500.Session (evaluateExpression)
import Test.Hspec (Spec, describe, it, shouldBe)

fact :: Text
fact = "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"

spec :: Spec
spec = do
  describe "the tutorial's worked examples" $ do
    it "arithmetic respects precedence" $
      evaluateExpression defaultConfig "" "2 + 3 * 4" `shouldBe` Right "14"

    it "a comparison answers TRUE or FALSE" $
      evaluateExpression defaultConfig "" "3 < 4" `shouldBe` Right "TRUE"

    it "DOUBLE(21) is 42" $
      evaluateExpression defaultConfig "DEF DOUBLE(X) = X + X" "DOUBLE(21)"
        `shouldBe` Right "42"

    it "FACT(5) is 120" $
      evaluateExpression defaultConfig fact "FACT(5)" `shouldBe` Right "120"

    it "a LET name stands for its value" $
      evaluateExpression defaultConfig "LET LIMIT = 100" "LIMIT + 1"
        `shouldBe` Right "101"

    it "a list built with CONS displays as a list" $
      evaluateExpression defaultConfig "" "CONS(1, CONS(2, CONS(3, NIL)))"
        `shouldBe` Right "(1 2 3)"

    it "HEAD and TAIL project a list" $ do
      evaluateExpression defaultConfig "" "HEAD(CONS(1, CONS(2, CONS(3, NIL))))"
        `shouldBe` Right "1"
      evaluateExpression defaultConfig "" "TAIL(CONS(1, CONS(2, CONS(3, NIL))))"
        `shouldBe` Right "(2 3)"

    it "the prelude measures and sums the list" $ do
      evaluateExpression defaultConfig "" "LENGTH(CONS(1, CONS(2, CONS(3, NIL))))"
        `shouldBe` Right "3"
      evaluateExpression defaultConfig "" "SUM(CONS(1, CONS(2, CONS(3, NIL))))"
        `shouldBe` Right "6"

    it "APPEND joins and REVERSE turns a list around" $ do
      evaluateExpression defaultConfig "" "APPEND(CONS(1, NIL), CONS(2, NIL))"
        `shouldBe` Right "(1 2)"
      evaluateExpression defaultConfig "" "REVERSE(CONS(1, CONS(2, CONS(3, NIL))))"
        `shouldBe` Right "(3 2 1)"

    it "the error examples read as the tutorial prints them" $ do
      evaluateExpression defaultConfig fact "FACT(1, 2)"
        `shouldBe` Left "ERROR: FACT TAKES 1, GOT 2"
      evaluateExpression defaultConfig "" "1 / 0"
        `shouldBe` Left "ERROR: DIVISION BY ZERO"
      evaluateExpression defaultConfig "" "NOSUCH(1)"
        `shouldBe` Left "ERROR: UNDEFINED NAME NOSUCH"
      evaluateExpression defaultConfig "" "HEAD(NIL)"
        `shouldBe` Left "ERROR: HEAD OF A NON-PAIR"
