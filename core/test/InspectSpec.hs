{-# LANGUAGE OverloadedStrings #-}

-- | The inspector (SPEC 5.7): stepping a program through
-- 'Fc1500.Inspect' must agree with the conformance runner
-- (SPEC 6) on the same program - the issue's acceptance
-- criterion - and its snapshots must carry the registers in
-- display form.
module InspectSpec (spec) where

import Data.List (sort)
import Data.Maybe (fromMaybe)
import Data.Text (Text)
import qualified Data.Text as Text
import qualified Data.Text.IO as TextIO
import Fc1500.Asm (assemble)
import Fc1500.Display (displayReadValue)
import Fc1500.Inspect
  ( FrameKind (..),
    FrameSnapshot (..),
    Snapshot (..),
    SnapshotStatus (..),
    inspectSource,
    inspectSteps,
    snapshotText,
    valueTreeText,
  )
import Fc1500.Machine (Config (..), defaultConfig)
import Fc1500.Vector
  ( Expectation (..),
    Vector (..),
    faultConstructor,
    parseVector,
  )
import System.Directory (doesDirectoryExist, listDirectory)
import System.FilePath (takeExtension)
import Test.Hspec (Spec, describe, it, shouldBe, shouldSatisfy)

-- | The factorial program of the conformance vector
-- 14-factorial, verbatim: it halts with 120 in 77 steps using
-- 8 cells.
factorialProgram :: Text
factorialProgram =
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

spec :: Spec
spec = do
  describe "inspectSteps" $ do
    it "starts at the initial state" $ do
      case assemble factorialProgram of
        Left err -> fail (show err)
        Right code -> do
          let snap = inspectSteps defaultConfig code 0
          snapshotStatus snap `shouldBe` SnapshotRunning
          snapshotSteps snap `shouldBe` 0
          snapshotCells snap `shouldBe` 0
          snapshotStack snap `shouldBe` []
          snapshotEnv snap `shouldBe` []
          snapshotControl snap `shouldBe` ["DUM", "LDC 5", "LDF (LD 0 LDC 0 EQ SEL (LDC 1 JOIN) (LD 0 LD 0 LDC 1 SUB LD 1 AP MUL JOIN) RTN)", "RAP", "STOP"]
          snapshotDump snap `shouldBe` []

    it "halts the factorial with the vector's counts" $ do
      case assemble factorialProgram of
        Left err -> fail (show err)
        Right code -> do
          let snap = inspectSteps defaultConfig code 77
          snapshotStatus snap `shouldBe` SnapshotHalted "120"
          snapshotSteps snap `shouldBe` 77
          snapshotCells snap `shouldBe` 8

    it "stops at the halt however far it is asked to step" $ do
      case assemble factorialProgram of
        Left err -> fail (show err)
        Right code -> do
          let snap = inspectSteps defaultConfig code 100000
          snapshotStatus snap `shouldBe` SnapshotHalted "120"
          snapshotSteps snap `shouldBe` 77

    it "shows each dump frame with its own saved registers" $ do
      case assemble factorialProgram of
        Left err -> fail (show err)
        Right code -> do
          -- Step 14 is just after the recursive AP: the dump
          -- holds the frame that AP saved, the branch frame
          -- SEL saved under it, and the frame RAP saved at the
          -- start, most recent first (SPEC 5.7).
          let snap = inspectSteps defaultConfig code 14
          snapshotDump snap
            `shouldBe` [ FrameSnapshot CallFrameKind ["5"] ["5", "<CLOSURE>"] ["MUL", "JOIN"],
                         FrameSnapshot BranchFrameKind [] [] ["RTN"],
                         FrameSnapshot CallFrameKind [] ["<CLOSURE>"] ["STOP"]
                       ]

    it "shows the state before a fault, counting the faulting instruction" $ do
      case inspectSource defaultConfig "LDC 1\nLDC 0\nDIV\nSTOP\n" 10 of
        Left err -> fail (Text.unpack err)
        Right snap -> do
          case snapshotStatus snap of
            SnapshotFaulted fault _ ->
              faultConstructor fault `shouldBe` "DivisionByZero"
            other -> fail ("expected a fault, got " <> show other)
          snapshotSteps snap `shouldBe` 3
          snapshotStack snap `shouldBe` ["0", "1"]

  describe "inspectSource" $ do
    it "reports an assembly error as a display line" $ do
      inspectSource defaultConfig "BOGUS\n" 0
        `shouldBe` Left "ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS"

  describe "snapshotText" $ do
    it "carries the halted outcome, one fact per line" $ do
      case inspectSource defaultConfig factorialProgram 77 of
        Left err -> fail (Text.unpack err)
        Right snap -> do
          let text = snapshotText snap
          text `shouldSatisfy` Text.isInfixOf "STATUS halted\n"
          text `shouldSatisfy` Text.isInfixOf "STEPS 77\n"
          text `shouldSatisfy` Text.isInfixOf "CELLS 8\n"
          text `shouldSatisfy` Text.isInfixOf "VALUE 120\n"
          text `shouldSatisfy` Text.isInfixOf "S 120\n"

    it "carries each frame as a header line and its register lines" $ do
      case inspectSource defaultConfig factorialProgram 14 of
        Left err -> fail (Text.unpack err)
        Right snap -> do
          let text = snapshotText snap
          text
            `shouldSatisfy` Text.isInfixOf
              "D CALL\n\
              \DS 5\n\
              \DE 5\n\
              \DE <CLOSURE>\n\
              \DC MUL\n\
              \DC JOIN\n\
              \D BRANCH\n\
              \DC RTN\n\
              \D CALL\n\
              \DE <CLOSURE>\n\
              \DC STOP\n"

  describe "valueTreeText" $ do
    -- The list (1 2), built tail first: the (2) pair is cell
    -- 0, the (1 2) pair is cell 1, and the run halts at
    -- step 6 with the list on the stack.
    let listProgram =
          Text.unlines ["LDC nil", "LDC 2", "CONS", "LDC 1", "CONS", "STOP"]
    it "renders a pair as its address, its display form and its two children" $ do
      valueTreeText defaultConfig listProgram 6 "S 0"
        `shouldBe` Right
          "NODE pair @1 (1 2)\n\
          \CHILD head int - - 1\n\
          \CHILD tail pair @0 X (2)\n"
    it "follows a path of steps from the located value" $ do
      valueTreeText defaultConfig listProgram 6 "S 0 tail"
        `shouldBe` Right
          "NODE pair @0 (2)\n\
          \CHILD head int - - 2\n\
          \CHILD tail nil - - NIL\n"
    it "renders a closure as its code and its captured environment, the knot a reference" $ do
      valueTreeText defaultConfig factorialProgram 14 "E 1"
        `shouldBe` Right
          "NODE closure @1 <CLOSURE>\n\
          \CHILD code code - - (LD 0 LDC 0 EQ SEL (LDC 1 JOIN) (LD 0 LD 0 LDC 1 SUB LD 1 AP MUL JOIN) RTN)\n\
          \CHILD env0 closure @1 R <CLOSURE>\n"
    it "locates values in the live environment and in a frame" $ do
      valueTreeText defaultConfig factorialProgram 14 "E 0"
        `shouldBe` Right "NODE int - 4\n"
      valueTreeText defaultConfig factorialProgram 14 "D 0 S 0"
        `shouldBe` Right "NODE int - 5\n"
    it "answers NO SUCH VALUE for places and paths that do not resolve" $ do
      valueTreeText defaultConfig factorialProgram 14 "S 9"
        `shouldBe` Left "ERROR: NO SUCH VALUE"
      valueTreeText defaultConfig factorialProgram 3 "S 0 head"
        `shouldBe` Left "ERROR: NO SUCH VALUE"
      valueTreeText defaultConfig factorialProgram 14 "D 1 S 0"
        `shouldBe` Left "ERROR: NO SUCH VALUE"
      valueTreeText defaultConfig factorialProgram 14 "sideways"
        `shouldBe` Left "ERROR: NO SUCH VALUE"
    it "reports an assembly error as a display line" $ do
      valueTreeText defaultConfig "BOGUS\n" 0 "S 0"
        `shouldBe` Left "ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS"

  describe "agreement with the conformance vectors" $ do
    it "reaches every vector's expected outcome by stepping" $ do
      root <- vectorRoot
      entries <- sort <$> listDirectory root
      let files = filter (\entry -> takeExtension entry == ".vector") entries
      results <- mapM (checkFile root) files
      concat results `shouldBe` []
  where
    -- The set lives at the repository root (SPEC 6), as in
    -- VectorsSpec; the package-local path is the fallback.
    vectorRoot = do
      published <- doesDirectoryExist "../conformance"
      pure
        ( if published
            then "../conformance"
            else "conformance"
        )
    checkFile root file = do
      text <- TextIO.readFile (root <> "/" <> file)
      case parseVector text of
        Left err -> pure [file <> ": does not parse: " <> show err]
        Right vector -> pure (checkVectorAgreement file vector)

-- | Step a vector's program to its end through the inspector
-- and compare with the vector's expectation, in the
-- configuration checkVector builds (SPEC 6).
checkVectorAgreement :: FilePath -> Vector -> [String]
checkVectorAgreement file vector =
  case assemble (vectorProgram vector) of
    Left err -> [file <> ": does not assemble: " <> show err]
    Right code ->
      let config =
            defaultConfig
              { configCellBudget =
                  fromMaybe (configCellBudget defaultConfig) (vectorCellBudget vector),
                configStepBudget = vectorStepBudget vector
              }
          snap = inspectSteps config code 1000000
       in case (snapshotStatus snap, vectorExpect vector) of
            (SnapshotHalted value, ExpectHalt expected)
              | value /= displayReadValue expected ->
                  [file <> ": halted with " <> Text.unpack value]
              | otherwise ->
                  countError "steps" (vectorSteps vector) (snapshotSteps snap)
                    <> countError "cells" (vectorCells vector) (snapshotCells snap)
            (SnapshotFaulted fault _, ExpectFault name)
              | faultConstructor fault /= name ->
                  [file <> ": faulted with " <> show fault]
              | otherwise -> []
            (status, _) -> [file <> ": unexpected status " <> show status]
  where
    countError _ Nothing _ = []
    countError label (Just expected) actual
      | expected == actual = []
      | otherwise = [file <> ": wrong " <> label]
