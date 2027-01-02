{-# LANGUAGE OverloadedStrings #-}

-- | The inspector's view of the machine (SPEC 5.7): a
-- program stepped from its initial state, with the four
-- registers, the heap occupancy and the step counter rendered
-- in display form. Stepping here is the machine's own 'step',
-- the same function the conformance runner of SPEC 6 is built
-- on, so a state the inspector shows is a state the runner
-- passes through.
module Fc1500.Inspect
  ( FrameKind (..),
    FrameSnapshot (..),
    Snapshot (..),
    SnapshotStatus (..),
    inspectSteps,
    inspectSource,
    snapshotText,
    valueTreeText,
  )
where

import Data.Char (digitToInt, isDigit)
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
import Fc1500.Value (Addr (..), Code, Env (..), Instruction (..), Value (..))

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

-- | The kind of a dump frame: a call frame saved by AP or
-- RAP, or a branch (control) frame saved by SEL.
data FrameKind
  = CallFrameKind
  | BranchFrameKind
  deriving (Eq, Show)

-- | One dump frame in display form (SPEC 5.7): its kind and
-- its own saved registers. A call frame carries its saved
-- stack, environment and control list; a branch frame
-- carries only the control list it resumes at JOIN, and its
-- stack and environment are empty.
data FrameSnapshot = FrameSnapshot
  { frameKind :: FrameKind,
    frameStack :: [Text],
    frameEnv :: [Text],
    frameControl :: [Text]
  }
  deriving (Eq, Show)

-- | One moment of a run, in display form: the status, the
-- counters, S / E / C as lines of text, and the dump as
-- frame snapshots, most recently saved first.
data Snapshot = Snapshot
  { snapshotStatus :: SnapshotStatus,
    snapshotSteps :: Int,
    snapshotCells :: Int,
    snapshotStack :: [Text],
    snapshotEnv :: [Text],
    snapshotControl :: [Text],
    snapshotDump :: [FrameSnapshot]
  }
  deriving (Eq, Show)

-- | Step a program at most the given number of instructions
-- from its initial state, stopping early at a halt or a
-- fault, and return the state it stopped at with the
-- outcome. On a fault the state is the one before the
-- faulting instruction; the snapshot counts that instruction
-- (5.7), so 'inspectSteps' adds it back.
advance :: Config -> Code -> Int -> (MachineState, SnapshotStatus)
advance config code = go (initialState code)
  where
    go state remaining
      | remaining <= 0 = (state, SnapshotRunning)
      | otherwise =
          case step config state of
            Left fault -> (state, SnapshotFaulted fault (displayFault fault))
            Right (Halt final value) ->
              (final, SnapshotHalted (displayValue (stateHeap final) value))
            Right (Continue next) -> go next (remaining - 1)

-- | Step a program at most the given number of instructions
-- from its initial state, stopping early at a halt or a
-- fault, and snapshot where it stands.
inspectSteps :: Config -> Code -> Int -> Snapshot
inspectSteps config code count =
  case advance config code count of
    (state, status@(SnapshotFaulted _ _)) ->
      snapshotOf status state (stateSteps state + 1)
    (state, status) -> snapshotOf status state (stateSteps state)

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
      snapshotDump = map (frameSnapshotOf heap) (stateDump state)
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

-- | A code list in display form: its instructions in
-- display form, separated by spaces.
codeListText :: Heap -> Code -> Text
codeListText heap code = Text.intercalate " " (map (instructionText heap) code)

-- | One instruction in display form: its mnemonic, with a
-- literal operand in the notation of 6.2 and a nested code
-- list in parentheses.
instructionText :: Heap -> Instruction -> Text
instructionText heap instruction =
  case instruction of
    Ldc value -> "LDC " <> displayReadValue (readBack heap value)
    Ld index -> "LD " <> Text.pack (show index)
    Ldf body -> "LDF (" <> codeListText heap body <> ")"
    Dum -> "DUM"
    Ap -> "AP"
    Rap -> "RAP"
    Rtn -> "RTN"
    Sel taken missed ->
      "SEL (" <> codeListText heap taken <> ") (" <> codeListText heap missed <> ")"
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

-- | One dump frame as a frame snapshot: a call frame with
-- its saved stack, environment and full control list, a
-- branch frame with the full list it resumes at JOIN.
frameSnapshotOf :: Heap -> DumpFrame -> FrameSnapshot
frameSnapshotOf heap frame =
  case frame of
    CallFrame stack env control ->
      FrameSnapshot
        CallFrameKind
        (map valueText stack)
        (envTexts heap env)
        (map (instructionText heap) control)
    ControlFrame control ->
      FrameSnapshot
        BranchFrameKind
        []
        []
        (map (instructionText heap) control)
  where
    valueText value = displayReadValue (readBack heap value)

-- | A snapshot in the bridge's text form: one fact per line.
-- The header lines are STATUS (running, halted or faulted),
-- STEPS and CELLS, then VALUE for a halt or FAULT for a
-- fault, then one line per register entry, prefixed S, E or
-- C, then the dump: for each frame a header line, D CALL or
-- D BRANCH, followed by the frame's own register lines,
-- prefixed DS, DE and DC. Display texts never contain a
-- newline (the notation of 6.2 escapes them in text
-- literals), so the form parses by lines, structurally,
-- with nothing left to trust.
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
      <> concatMap frameLines (snapshotDump snap)
  where
    (statusWord, outcomeLines) =
      case snapshotStatus snap of
        SnapshotRunning -> ("running", [])
        SnapshotHalted value -> ("halted", ["VALUE " <> value])
        SnapshotFaulted _ line -> ("faulted", ["FAULT " <> line])
    frameLines frame =
      [ "D " <> kindWord (frameKind frame)
      ]
        <> map ("DS " <>) (frameStack frame)
        <> map ("DE " <>) (frameEnv frame)
        <> map ("DC " <>) (frameControl frame)
    kindWord CallFrameKind = "CALL"
    kindWord BranchFrameKind = "BRANCH"

-- | The value tree of one value in a stepped state (SPEC
-- 5.7): assemble the program, step it as 'inspectSource'
-- does, locate a value in the state the stepping stopped
-- at, follow a path of steps from it, and render the value
-- found there one level deep. The address names the place:
-- S n is the stack entry n from the top, E n the environment
-- entry n, D f S n and D f E n a call frame's entries; the
-- steps after the place are head and tail through pairs and
-- env0, env1, ... through a closure's captured environment.
-- A place or a step that does not resolve is the error line
-- ERROR: NO SUCH VALUE; an assembly error is its own line.
valueTreeText :: Config -> Text -> Int -> Text -> Either Text Text
valueTreeText config source count address =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code ->
      let (state, _) = advance config code count
          heap = stateHeap state
       in case locateRoot state (Text.splitOn " " address) of
            Nothing -> Left "ERROR: NO SUCH VALUE"
            Just (root, steps) ->
              case followSteps heap root [] steps of
                Nothing -> Left "ERROR: NO SUCH VALUE"
                Just (value, ancestors) -> Right (renderTree heap value ancestors)

-- | The root of an address: the value it names, with the
-- steps that remain to follow from it.
locateRoot :: MachineState -> [Text] -> Maybe (Value, [Text])
locateRoot state tokens =
  case tokens of
    "S" : indexText : steps ->
      withIndex indexText (atIndex (stateStack state)) steps
    "E" : indexText : steps ->
      withIndex indexText (envEntry heap (stateEnv state)) steps
    "D" : frameText : "S" : indexText : steps ->
      withFrame frameText indexText frameStackAt steps
    "D" : frameText : "E" : indexText : steps ->
      withFrame frameText indexText (frameEnvAt heap) steps
    _ -> Nothing
  where
    heap = stateHeap state
    withIndex indexText pick steps = do
      index <- parseIndex indexText
      value <- pick index
      pure (value, steps)
    withFrame frameText indexText pick steps = do
      frameIndex <- parseIndex frameText
      frame <- atIndex (stateDump state) frameIndex
      index <- parseIndex indexText
      value <- pick frame index
      pure (value, steps)

-- | A call frame's stack entry; a branch frame has none.
frameStackAt :: DumpFrame -> Int -> Maybe Value
frameStackAt frame index =
  case frame of
    CallFrame stack _ _ -> atIndex stack index
    ControlFrame _ -> Nothing

-- | A call frame's environment entry; a branch frame has
-- none.
frameEnvAt :: Heap -> DumpFrame -> Int -> Maybe Value
frameEnvAt heap frame index =
  case frame of
    CallFrame _ env _ -> envEntry heap env index
    ControlFrame _ -> Nothing

-- | Follow steps from a value, collecting the heap
-- addresses of the pair and closure nodes passed through:
-- those are the ancestors a rendered node's children are
-- checked against, so a value that occurs again on its own
-- path renders as a reference (5.7).
followSteps :: Heap -> Value -> [Addr] -> [Text] -> Maybe (Value, [Addr])
followSteps _ value ancestors [] = Just (value, ancestors)
followSteps heap value ancestors (token : rest) = do
  (next, own) <- stepValue heap value token
  followSteps heap next (ancestors <> maybe [] pure own) rest

-- | One step from a value: head or tail of a pair, or the
-- entry envN of a closure's captured environment. The
-- node's own address goes with it, for the ancestor list.
stepValue :: Heap -> Value -> Text -> Maybe (Value, Maybe Addr)
stepValue heap value token =
  case value of
    VPair addr
      | token == "head" -> pairPart addr True
      | token == "tail" -> pairPart addr False
      | otherwise -> Nothing
    VClosure addr ->
      case parseEnvStep token of
        Just index -> do
          cell <- fetchCell addr heap
          case cell of
            ClosureCell _ env -> do
              entry <- envEntry heap env index
              pure (entry, Just addr)
            _ -> Nothing
        Nothing -> Nothing
    _ -> Nothing
  where
    pairPart addr isHead = do
      cell <- fetchCell addr heap
      case cell of
        ConsCell headValue tailValue ->
          pure (if isHead then headValue else tailValue, Just addr)
        _ -> Nothing

-- | The index in a step of the form envN, if it is one.
parseEnvStep :: Text -> Maybe Int
parseEnvStep token = Text.stripPrefix "env" token >>= parseIndex

-- | A non-negative decimal index, read digit by digit.
parseIndex :: Text -> Maybe Int
parseIndex text
  | Text.null text = Nothing
  | Text.all isDigit text =
      Just (Text.foldl' (\acc char -> acc * 10 + digitToInt char) 0 text)
  | otherwise = Nothing

-- | The entry at an index, counting from the head.
atIndex :: [a] -> Int -> Maybe a
atIndex values index =
  case drop index values of
    value : _ -> Just value
    [] -> Nothing

-- | The value an environment chain holds at an index,
-- counting from the most recent binding.
envEntry :: Heap -> Env -> Int -> Maybe Value
envEntry _ EmptyEnv _ = Nothing
envEntry heap (EnvAt addr) index =
  case fetchCell addr heap of
    Just (EnvCell value rest)
      | index == 0 -> Just value
      | index > 0 -> envEntry heap rest (index - 1)
    _ -> Nothing

-- | Every value an environment chain holds, most recent
-- first.
envValues :: Heap -> Env -> [Value]
envValues _ EmptyEnv = []
envValues heap (EnvAt addr) =
  case fetchCell addr heap of
    Just (EnvCell value rest) -> value : envValues heap rest
    _ -> []

-- | Render a value one level deep: a NODE line (its kind,
-- its cell address if it is heap-backed, and its display
-- form), then one CHILD line per component - a pair's head
-- and tail, a closure's code and captured environment
-- entries. A child whose address is among the ancestors, or
-- is the node's own, is flagged R (a reference, not to be
-- expanded further); a heap-backed child that is not is
-- flagged X; the rest are leaves, flagged -.
renderTree :: Heap -> Value -> [Addr] -> Text
renderTree heap value ancestors =
  Text.unlines (nodeLine : childLines)
  where
    nodeLine =
      "NODE "
        <> valueKind value
        <> " "
        <> valueAddress value
        <> " "
        <> displayReadValue (readBack heap value)
    childLines =
      case value of
        VPair addr ->
          case fetchCell addr heap of
            Just (ConsCell headValue tailValue) ->
              [ childLine "head" headValue,
                childLine "tail" tailValue
              ]
            _ -> []
        VClosure addr ->
          case fetchCell addr heap of
            Just (ClosureCell code env) ->
              ("CHILD code code - - (" <> codeListText heap code <> ")")
                : zipWith
                  (\index entry -> childLine ("env" <> Text.pack (show index)) entry)
                  [0 :: Int ..]
                  (envValues heap env)
            _ -> []
        _ -> []
    childLine stepName child =
      "CHILD "
        <> stepName
        <> " "
        <> valueKind child
        <> " "
        <> valueAddress child
        <> " "
        <> childFlag child
        <> " "
        <> displayReadValue (readBack heap child)
    childFlag child =
      case ownAddress child of
        Nothing -> "-"
        Just addr -> if addr `elem` ancestorsWithSelf then "R" else "X"
    ancestorsWithSelf = ancestors <> maybe [] pure (ownAddress value)

-- | A value's kind word in the tree form.
valueKind :: Value -> Text
valueKind value =
  case value of
    VInt _ -> "int"
    VBool _ -> "bool"
    VText _ -> "text"
    VNil -> "nil"
    VPair _ -> "pair"
    VClosure _ -> "closure"
    VDummy -> "dummy"

-- | A value's cell address in the tree form, or - for a
-- value that lives in a register rather than a cell.
valueAddress :: Value -> Text
valueAddress value =
  case ownAddress value of
    Just (Addr raw) -> "@" <> Text.pack (show raw)
    Nothing -> "-"

-- | The cell a heap-backed value lives in, if it lives in
-- one.
ownAddress :: Value -> Maybe Addr
ownAddress value =
  case value of
    VPair addr -> Just addr
    VClosure addr -> Just addr
    _ -> Nothing
