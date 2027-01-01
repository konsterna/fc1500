{-# LANGUAGE OverloadedStrings #-}

-- | The plotter's printed forms (SPEC 5.9): expression
-- trees and reduction traces, as the core renders them for
-- the shell to put on paper.
module PlotSpec (spec) where

import qualified Data.Text as Text
import Fc1500.Machine (defaultConfig, expandedConfig)
import Fc1500.Plot (expressionTree, traceExpression)
import Test.Hspec (Spec, describe, it, shouldBe, shouldSatisfy)

spec :: Spec
spec = do
  describe "expressionTree" $ do
    it "prints a literal as itself" $
      expressionTree "42" `shouldBe` "42"

    it "prints names, booleans and nil as written" $ do
      expressionTree "X" `shouldBe` "X"
      expressionTree "TRUE" `shouldBe` "TRUE"
      expressionTree "NIL" `shouldBe` "NIL"

    it "indents operands under their operator, two spaces per level" $
      expressionTree "1 + 2 * 3"
        `shouldBe` Text.intercalate "\n" ["+", "  1", "  *", "    2", "    3"]

    it "prints an application with its arguments as children" $
      expressionTree "FACT(5)" `shouldBe` Text.intercalate "\n" ["FACT", "  5"]

    it "prints a conditional with condition, then-branch and else-branch in order" $
      expressionTree "IF N = 0 THEN 1 ELSE 2"
        `shouldBe` Text.intercalate
          "\n"
          ["IF", "  =", "    N", "    0", "  1", "  2"]

    it "prints word operators and negation in canonical form" $ do
      expressionTree "NOT TRUE" `shouldBe` Text.intercalate "\n" ["NOT", "  TRUE"]
      expressionTree "10 MOD 3" `shouldBe` Text.intercalate "\n" ["MOD", "  10", "  3"]
      expressionTree "-X" `shouldBe` Text.intercalate "\n" ["-", "  X"]

    it "prints the text error line for an expression that does not read" $
      expressionTree "1 +" `shouldSatisfy` Text.isPrefixOf "TEXT ERROR "

  describe "traceExpression" $ do
    it "traces a short run from step 0 to its HALT line" $ do
      let trace = traceExpression defaultConfig "" "1 + 2"
      Text.lines trace `shouldSatisfy` \ls ->
        case ls of
          (firstLine : _) ->
            Text.isPrefixOf "0 " firstLine && last ls == "HALT 3"
          [] -> False

    it "names control heads by mnemonic, with LDC keeping its value" $ do
      let trace = traceExpression defaultConfig "" "1 + 2"
      trace `shouldSatisfy` Text.isInfixOf "LDC 1"
      trace `shouldSatisfy` Text.isInfixOf "ADD"

    it "evaluates against the given definitions and halts with the value" $ do
      let definitions = "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"
      last (Text.lines (traceExpression defaultConfig definitions "FACT(3)"))
        `shouldBe` "HALT 6"

    it "prints the fault line when the run faults" $ do
      let trace = traceExpression defaultConfig "" "1 / 0"
      last (Text.lines trace) `shouldBe` "ERROR: DIVISION BY ZERO"

    it "cuts a run that has not ended at 200 steps" $ do
      let definitions = "DEF LOOP(N) = LOOP(N + 1)"
          trace = traceExpression defaultConfig definitions "LOOP(0)"
      length (Text.lines trace) `shouldBe` 202
      last (Text.lines trace) `shouldBe` "... TRUNCATED AT 200 STEPS"

    it "prints the error line for a name the dictionary does not hold" $ do
      let trace = traceExpression defaultConfig "" "NOSUCH(1)"
      trace `shouldBe` "ERROR: UNDEFINED NAME NOSUCH"

    it "truncates a long run the same way under either configuration" $ do
      let definitions = "DEF BUILD(N) = IF N = 0 THEN NIL ELSE CONS(N, BUILD(N - 1))"
      last (Text.lines (traceExpression defaultConfig definitions "LENGTH(BUILD(800))"))
        `shouldBe` "... TRUNCATED AT 200 STEPS"
      last (Text.lines (traceExpression expandedConfig definitions "LENGTH(BUILD(800))"))
        `shouldBe` "... TRUNCATED AT 200 STEPS"
