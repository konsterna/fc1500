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
  ( ConsoleRun (..),
    FrameKind (..),
    FrameSnapshot (..),
    Snapshot (..),
    SnapshotStatus (..),
    consoleRunText,
    disassembleSource,
    evaluateForConsole,
    inspectSource,
    inspectSteps,
    snapshotText,
    stepOutSource,
    stepOverSource,
    valueTreeText,
    watchRunQuery,
    watchRunSource,
  )
import Fc1500.Machine (Config (..), Fault (..), defaultConfig)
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

    it "runs under the configuration's clock reading" $ do
      case inspectSource (defaultConfig {configClock = 45296}) "TIME\nSTOP\n" 2 of
        Left err -> fail (Text.unpack err)
        Right snap -> do
          snapshotStatus snap `shouldBe` SnapshotHalted "45296"
          snapshotSteps snap `shouldBe` 2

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

  describe "the current instruction in the listing" $ do
    it "names the block and offset the control list continues" $ do
      fmap snapshotAt (inspectSource defaultConfig factorialProgram 0)
        `shouldBe` Right (Just ("main", 0))
      fmap snapshotAt (inspectSource defaultConfig factorialProgram 3)
        `shouldBe` Right (Just ("main", 3))
      fmap snapshotAt (inspectSource defaultConfig factorialProgram 14)
        `shouldBe` Right (Just ("b1", 0))
      fmap snapshotAt (inspectSource defaultConfig factorialProgram 9)
        `shouldBe` Right (Just ("b3", 1))
    it "marks nothing when the control list is empty" $ do
      fmap snapshotAt (inspectSource defaultConfig "LDC 5\n" 1)
        `shouldBe` Right Nothing
    it "carries the mark in the snapshot text" $ do
      fmap snapshotText (inspectSource defaultConfig factorialProgram 14)
        `shouldBe` Right
          "STATUS running\n\
          \STEPS 14\n\
          \CELLS 4\n\
          \AT b1 0\n\
          \E 4\n\
          \E <CLOSURE>\n\
          \C LD 0\n\
          \C LDC 0\n\
          \C EQ\n\
          \C SEL (LDC 1 JOIN) (LD 0 LD 0 LDC 1 SUB LD 1 AP MUL JOIN)\n\
          \C RTN\n\
          \D CALL\n\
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

  describe "disassembleSource" $ do
    it "prints the canonical disassembly of the program" $ do
      disassembleSource factorialProgram
        `shouldBe` Right
          "DUM\n\
          \LDC 5\n\
          \LDF b1\n\
          \RAP\n\
          \STOP\n\
          \\n\
          \b1:\n\
          \  LD 0\n\
          \  LDC 0\n\
          \  EQ\n\
          \  SEL b2 b3\n\
          \  RTN\n\
          \\n\
          \b2:\n\
          \  LDC 1\n\
          \  JOIN\n\
          \\n\
          \b3:\n\
          \  LD 0\n\
          \  LD 0\n\
          \  LDC 1\n\
          \  SUB\n\
          \  LD 1\n\
          \  AP\n\
          \  MUL\n\
          \  JOIN\n"
    it "reports an assembly error as a display line" $ do
      disassembleSource "BOGUS\n"
        `shouldBe` Left "ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS"

  describe "stepOverSource and stepOutSource" $ do
    it "steps over a call to the state its return reaches" $ do
      let snap = stepOverSource defaultConfig factorialProgram 3
      fmap snapshotSteps snap `shouldBe` Right 76
      fmap snapshotStatus snap `shouldBe` Right SnapshotRunning
      fmap snapshotStack snap `shouldBe` Right ["120"]
      fmap snapshotControl snap `shouldBe` Right ["STOP"]
    it "steps over an inner call to just after its return" $ do
      let snap = stepOverSource defaultConfig factorialProgram 13
      fmap snapshotSteps snap `shouldBe` Right 73
      fmap snapshotStack snap `shouldBe` Right ["24", "5"]
      fmap snapshotControl snap `shouldBe` Right ["MUL", "JOIN"]
    it "steps over any other instruction by one step" $ do
      fmap snapshotSteps (stepOverSource defaultConfig factorialProgram 2)
        `shouldBe` Right 3
    it "steps over the final STOP into the halt" $ do
      let snap = stepOverSource defaultConfig factorialProgram 76
      fmap snapshotSteps snap `shouldBe` Right 77
      fmap snapshotStatus snap
        `shouldBe` Right (SnapshotHalted "120")
    it "stops a step over at a fault inside the call" $ do
      let program =
            Text.unlines
              [ "LDC 5",
                "LDF body",
                "AP",
                "STOP",
                "",
                "body:",
                "  LDC 1",
                "  LDC 0",
                "  DIV",
                "  RTN"
              ]
          snap = stepOverSource defaultConfig program 2
      fmap snapshotSteps snap `shouldBe` Right 6
      fmap snapshotStatus snap
        `shouldBe` Right
          ( SnapshotFaulted
              DivisionByZero
              "ERROR: DIVISION BY ZERO"
          )
    it "steps out of the current call to just after its return" $ do
      let snap = stepOutSource defaultConfig factorialProgram 14
      fmap snapshotSteps snap `shouldBe` Right 73
      fmap snapshotStack snap `shouldBe` Right ["24", "5"]
      fmap snapshotControl snap `shouldBe` Right ["MUL", "JOIN"]
    it "steps out through a branch frame without counting its JOIN" $ do
      fmap snapshotSteps (stepOutSource defaultConfig factorialProgram 8)
        `shouldBe` Right 76
    it "steps out at the top level runs to the end" $ do
      let snap = stepOutSource defaultConfig factorialProgram 0
      fmap snapshotSteps snap `shouldBe` Right 77
      fmap snapshotStatus snap
        `shouldBe` Right (SnapshotHalted "120")

  describe "evaluateForConsole" $ do
    it "evaluates against the given definitions and reports the halted run" $ do
      let run =
            evaluateForConsole
              defaultConfig
              "DEF DOUBLE(X) = X * 2\n"
              "DOUBLE(21)"
      fmap (snapshotStatus . consoleSnapshot) run
        `shouldBe` Right (SnapshotHalted "42")
      fmap (snapshotStack . consoleSnapshot) run
        `shouldBe` Right ["42"]
    it "gives a program the result's expansions can replay" $ do
      let run =
            evaluateForConsole
              defaultConfig
              ""
              "CONS(1, CONS(2, NIL))"
      fmap (snapshotStatus . consoleSnapshot) run
        `shouldBe` Right (SnapshotHalted "(1 2)")
      case run of
        Left err -> fail (Text.unpack err)
        Right found -> do
          disassembleSource (consoleProgram found)
            `shouldBe` Right (consoleProgram found)
          -- The addresses sit past the dictionary's own
          -- cells: the compiled program builds the dictionary
          -- in the heap before the expression's pairs.
          valueTreeText
            defaultConfig
            (consoleProgram found)
            (snapshotSteps (consoleSnapshot found))
            "S 0"
            `shouldBe` Right
              "NODE pair @11 (1 2)\n\
              \CHILD head int - - 1\n\
              \CHILD tail pair @10 X (2)\n"
    it "answers the device's error lines for what the device rejects" $ do
      evaluateForConsole defaultConfig "" "NOSUCH(1)"
        `shouldBe` Left "ERROR: UNDEFINED NAME NOSUCH"
      evaluateForConsole defaultConfig "" "1 / 0"
        `shouldBe` Left "ERROR: DIVISION BY ZERO"
      evaluateForConsole defaultConfig "" "2 +"
        `shouldSatisfy` either (Text.isPrefixOf "TEXT ERROR ") (const False)
    it "carries the snapshot and the program in one text" $ do
      let run = evaluateForConsole defaultConfig "" "1 + 2"
      fmap consoleRunText run
        `shouldSatisfy` either
          (const False)
          ( \text ->
              Text.isPrefixOf "STATUS halted\n" text
                && Text.isInfixOf "\nPROGRAM\n" text
          )

  describe "watchRunSource" $ do
    it "stops before the first application of the watched block" $ do
      let landed = watchRunSource defaultConfig factorialProgram 0 "fact"
      fmap snapshotSteps landed `shouldBe` Right 3
      fmap snapshotStatus landed `shouldBe` Right SnapshotRunning
      fmap (take 1 . snapshotControl) landed `shouldBe` Right ["RAP"]
    it "narrows an application watch by the argument" $ do
      let landed = watchRunSource defaultConfig factorialProgram 0 "fact 0"
      fmap snapshotSteps landed `shouldBe` Right 53
      fmap (take 1 . snapshotControl) landed `shouldBe` Right ["AP"]
      fmap (take 2 . snapshotStack) landed `shouldBe` Right ["<CLOSURE>", "0"]
    it "runs a watch from the state it is given" $ do
      fmap snapshotSteps (watchRunSource defaultConfig factorialProgram 14 "fact 0")
        `shouldBe` Right 53
    it "stops a value watch where the place first holds the value" $ do
      let onStack = watchRunSource defaultConfig factorialProgram 0 "S 0 120"
      fmap snapshotSteps onStack `shouldBe` Right 74
      fmap snapshotStatus onStack `shouldBe` Right SnapshotRunning
      let inEnv = watchRunSource defaultConfig factorialProgram 0 "E 0 0"
      fmap snapshotSteps inEnv `shouldBe` Right 54
    it "runs to the end when the watched value never appears" $ do
      let landed = watchRunSource defaultConfig factorialProgram 0 "S 0 (1 2)"
      fmap snapshotSteps landed `shouldBe` Right 77
      fmap snapshotStatus landed `shouldBe` Right (SnapshotHalted "120")
    it "refuses watches that name nothing or do not parse" $ do
      watchRunSource defaultConfig factorialProgram 0 "nosuch"
        `shouldBe` Left "ERROR: NO SUCH BLOCK nosuch"
      watchRunSource defaultConfig factorialProgram 0 "fact (1 2"
        `shouldBe` Left "ERROR: BAD VALUE"
      watchRunSource defaultConfig factorialProgram 0 ""
        `shouldBe` Left "ERROR: BAD WATCH"
      watchRunSource defaultConfig factorialProgram 0 "S x 1"
        `shouldBe` Left "ERROR: BAD WATCH"
    it "reads the packed query form the bridge passes" $ do
      fmap snapshotSteps (watchRunQuery defaultConfig factorialProgram "0 fact 0")
        `shouldBe` Right 53
      watchRunQuery defaultConfig factorialProgram "x fact"
        `shouldBe` Left "ERROR: BAD WATCH"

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
                configStepBudget = vectorStepBudget vector,
                configClock = maybe (configClock defaultConfig) toInteger (vectorClock vector)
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
