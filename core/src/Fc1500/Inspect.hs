{-# LANGUAGE OverloadedStrings #-}

-- | The inspector's view of the machine (SPEC 5.7): a
-- program stepped from its initial state, with the four
-- registers, the heap occupancy and the step counter rendered
-- in display form. Stepping here is the machine's own 'step',
-- the same function the conformance runner of SPEC 6 is built
-- on, so a state the inspector shows is a state the runner
-- passes through.
module Fc1500.Inspect
  ( Snapshot (..),
    SnapshotStatus (..),
    inspectSteps,
    inspectSource,
    snapshotText,
  )
where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Asm (assemble)
import Fc1500.Display (displayAsmError, displayFault, displayReadValue, displayValue)
import Fc1500.Heap (Cell (..), Heap, fetchCell, heapSize, readBack)
import Fc1500.Machine
  ( Config,
    DumpFrame (..),
    Fault,
    MachineState (..),
    StepResult (..),
    initialState,
    step,
  )
import Fc1500.Value (Code, Env (..), Instruction (..))

-- | Where a stepped run stands.
data SnapshotStatus
  = -- | Still running: the control list has not halted.
    SnapshotRunning
  | -- | Halted, with the value in display form.
    SnapshotHalted Text
  | -- | Faulted, with the fault and its display line. The
    -- snapshot's registers are the state before the faulting
    -- instruction; its step count includes that instruction
    -- (SPEC 5.7).
    SnapshotFaulted Fault Text
  deriving (Eq, Show)

-- | One moment of a run, in display form: the status, the
-- counters, and S / E / C / D as lines of text.
data Snapshot = Snapshot
  { snapshotStatus :: SnapshotStatus,
    snapshotSteps :: Int,
    snapshotCells :: Int,
    snapshotStack :: [Text],
    snapshotEnv :: [Text],
    snapshotControl :: [Text],
    snapshotDump :: [Text]
  }
  deriving (Eq, Show)

-- | Step a program at most the given number of instructions
-- from its initial state, stopping early at a halt or a
-- fault, and snapshot where it stands.
inspectSteps :: Config -> Code -> Int -> Snapshot
inspectSteps config code = go (initialState code)
  where
    go state remaining
      | remaining <= 0 = snapshotOf SnapshotRunning state (stateSteps state)
      | otherwise =
          case step config state of
            Left fault ->
              snapshotOf
                (SnapshotFaulted fault (displayFault fault))
                state
                (stateSteps state + 1)
            Right (Halt final value) ->
              snapshotOf
                (SnapshotHalted (displayValue (stateHeap final) value))
                final
                (stateSteps final)
            Right (Continue next) -> go next (remaining - 1)

-- | Assemble a program's source and step it under the given
-- configuration - the default, or the heap expansion
-- module's (5.8): the inspector panel's one call. An assembly
-- error is the left value, in display form.
inspectSource :: Config -> Text -> Int -> Either Text Snapshot
inspectSource config source count =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code -> Right (inspectSteps config code count)

-- | Render a machine state as a snapshot with the given
-- status and step count.
snapshotOf :: SnapshotStatus -> MachineState -> Int -> Snapshot
snapshotOf status state steps =
  Snapshot
    { snapshotStatus = status,
      snapshotSteps = steps,
      snapshotCells = heapSize heap,
      snapshotStack = map valueText (stateStack state),
      snapshotEnv = envTexts heap (stateEnv state),
      snapshotControl = map (instructionText heap) (stateControl state),
      snapshotDump = map (frameText heap) (stateDump state)
    }
  where
    heap = stateHeap state
    valueText value = displayReadValue (readBack heap value)

-- | The environment chain in display form, most recent
-- binding first: index 0 of LD is the first line.
envTexts :: Heap -> Env -> [Text]
envTexts _ EmptyEnv = []
envTexts heap (EnvAt addr) =
  case fetchCell addr heap of
    Just (EnvCell value rest) -> displayReadValue (readBack heap value) : envTexts heap rest
    _ -> []

-- | One instruction in display form: its mnemonic, with a
-- literal operand in the notation of 6.2 and a nested code
-- list in parentheses.
instructionText :: Heap -> Instruction -> Text
instructionText heap instruction =
  case instruction of
    Ldc value -> "LDC " <> displayReadValue (readBack heap value)
    Ld index -> "LD " <> Text.pack (show index)
    Ldf body -> "LDF (" <> codeText body <> ")"
    Dum -> "DUM"
    Ap -> "AP"
    Rap -> "RAP"
    Rtn -> "RTN"
    Sel taken missed -> "SEL (" <> codeText taken <> ") (" <> codeText missed <> ")"
    Join -> "JOIN"
    Add -> "ADD"
    Sub -> "SUB"
    Mul -> "MUL"
    Div -> "DIV"
    Rem -> "REM"
    Eq -> "EQ"
    Lt -> "LT"
    Gt -> "GT"
    Cons -> "CONS"
    Car -> "CAR"
    Cdr -> "CDR"
    Atom -> "ATOM"
    Stop -> "STOP"
  where
    codeText code = Text.intercalate " " (map (instructionText heap) code)

-- | One dump frame in display form: a call frame with its
-- saved stack and environment and the head of its control
-- list, a control frame with the head of the list it resumes.
frameText :: Heap -> DumpFrame -> Text
frameText heap frame =
  case frame of
    CallFrame stack env control ->
      "CALL S:["
        <> Text.intercalate " " (map valueText stack)
        <> "] E:["
        <> Text.intercalate " " (envTexts heap env)
        <> "] C:"
        <> headText control
    ControlFrame control -> "BRANCH C:" <> headText control
  where
    valueText value = displayReadValue (readBack heap value)
    headText [] = "(END)"
    headText (instruction : _) = instructionText heap instruction

-- | A snapshot in the bridge's text form: one fact per line.
-- The header lines are STATUS (running, halted or faulted),
-- STEPS and CELLS, then VALUE for a halt or FAULT for a
-- fault, then one line per register entry, prefixed S, E, C
-- or D. Display texts never contain a newline (the notation
-- of 6.2 escapes them in text literals), so the form parses
-- by lines, structurally, with nothing left to trust.
snapshotText :: Snapshot -> Text
snapshotText snap =
  Text.unlines $
    [ "STATUS " <> statusWord,
      "STEPS " <> Text.pack (show (snapshotSteps snap)),
      "CELLS " <> Text.pack (show (snapshotCells snap))
    ]
      <> outcomeLines
      <> map ("S " <>) (snapshotStack snap)
      <> map ("E " <>) (snapshotEnv snap)
      <> map ("C " <>) (snapshotControl snap)
      <> map ("D " <>) (snapshotDump snap)
  where
    (statusWord, outcomeLines) =
      case snapshotStatus snap of
        SnapshotRunning -> ("running", [])
        SnapshotHalted value -> ("halted", ["VALUE " <> value])
        SnapshotFaulted _ line -> ("faulted", ["FAULT " <> line])
