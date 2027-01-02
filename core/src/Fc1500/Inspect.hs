{-# LANGUAGE OverloadedStrings #-}

-- | The inspector's view of the machine (SPEC 5.7): a
-- program stepped from its initial state, with the four
-- registers, the heap occupancy and the step counter rendered
-- in display form. Stepping here is the machine's own 'step',
-- the same function the conformance runner of SPEC 6 is built
-- on, so a state the inspector shows is a state the runner
-- passes through.
module Fc1500.Inspect
  ( ConsoleRun (..),
    FrameKind (..),
    FrameSnapshot (..),
    Snapshot (..),
    SnapshotStatus (..),
    consoleRunText,
    disassembleSource,
    evaluateForConsole,
    inspectSteps,
    inspectSource,
    snapshotText,
    stepOutSource,
    stepOverSource,
    valueTreeText,
    watchRunQuery,
    watchRunSource,
  )
where

import Data.Bifunctor (first)
import Data.Char (digitToInt, isDigit)
import Data.Maybe (listToMaybe)
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Asm (assemble, assembleBlocks, disassemble, programBlocks)
import Fc1500.Compile (compileExpression)
import Fc1500.Display
  ( displayAsmError,
    displayCompileError,
    displayFault,
    displayParseError,
    displayReadValue,
    displayValue,
  )
import Fc1500.Parse (parseExpression)
import Fc1500.Session (buildDictionary)
import Fc1500.Vector (parseValueText)
import Fc1500.Heap (Cell (..), Heap, ReadValue, fetchCell, heapSize, readBack)
import Fc1500.Machine
  ( Config,
    DumpFrame (..),
    Fault,
    MachineState (..),
    Outcome (..),
    StepResult (..),
    initialState,
    lookupEnv,
    runMachine,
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
    snapshotDump :: [FrameSnapshot],
    -- | The current instruction's place in the program's
    -- listing (SPEC 5.7): the first block, in disassembly
    -- order, whose instruction list the control list
    -- continues, and the offset at which it continues it.
    -- Nothing when the control list is empty.
    snapshotAt :: Maybe (Text, Int)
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
  finishSnapshot (blocksOf code) (advance config code count)

-- | Assemble a program's source and step it under the given
-- configuration - the default, or the heap expansion
-- module's (5.8): the inspector panel's one call. An assembly
-- error is the left value, in display form.
inspectSource :: Config -> Text -> Int -> Either Text Snapshot
inspectSource config source count =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code -> Right (inspectSteps config code count)

-- | A console evaluation's outcome (SPEC 5.7): the halted
-- run's snapshot, and the compiled program in canonical
-- disassembly - the text the result's expansions replay.
data ConsoleRun = ConsoleRun
  { consoleSnapshot :: Snapshot,
    consoleProgram :: Text
  }
  deriving (Eq, Show)

-- | Evaluate a FUNDAMENTAL expression against a dictionary
-- built from the given definitions, for the panel's console
-- (SPEC 5.7): the expression is compiled with the dictionary
-- and run to its halt, and the run is reported as its
-- snapshot and its program. What the device would reject -
-- a text, entry or dictionary error, or a fault in the run -
-- is the left value, in the display line of 5.4, exactly as
-- 'Fc1500.Session.evaluateExpression' answers it; the
-- console differs from the device only in keeping the run.
evaluateForConsole :: Config -> Text -> Text -> Either Text ConsoleRun
evaluateForConsole config definitionsSource expressionSource = do
  dictionary <- buildDictionary definitionsSource
  expression <- first displayParseError (parseExpression expressionSource)
  code <- first displayCompileError (compileExpression dictionary expression)
  case runMachine config code of
    Halted _ steps _ _ _ _ ->
      Right (ConsoleRun (inspectSteps config code steps) (disassemblyOf code))
    Faulted fault -> Left (displayFault fault)

-- | The canonical disassembly of a compiled program.
-- Compiled code's constants are literals, so this cannot
-- fail; the empty fallback only keeps the function total.
disassemblyOf :: Code -> Text
disassemblyOf code =
  case disassemble code of
    Right text -> text
    Left _ -> ""

-- | A console run in its line form for the bridge: the
-- snapshot's text, a PROGRAM line, and the program itself.
consoleRunText :: ConsoleRun -> Text
consoleRunText run =
  snapshotText (consoleSnapshot run) <> "PROGRAM\n" <> consoleProgram run

-- | The canonical disassembly of a program's source (SPEC
-- 2.5): the listing the panel shows. An assembly error is
-- the left value, in display form; disassembling assembled
-- code cannot fail, since its constants are literals.
disassembleSource :: Text -> Either Text Text
disassembleSource source =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code ->
      case disassemble code of
        Right text -> Right text
        Left _ -> Left "ERROR: CORE FAULT"

-- | Step a program to a step count, then step over one call
-- (SPEC 5.7): on an AP or RAP, run until the frame the call
-- saved has been restored by its RTN; on any other
-- instruction, one step. A state that is not running is
-- returned as it stands.
stepOverSource :: Config -> Text -> Int -> Either Text Snapshot
stepOverSource config source count =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code ->
      let (state, status) = advance config code count
       in Right
            ( finishSnapshot
                (blocksOf code)
                ( case status of
                    SnapshotRunning -> stepTargetOver config state
                    _ -> (state, status)
                )
            )

-- | Step a program to a step count, then step out of the
-- current call (SPEC 5.7): run until the most recently saved
-- call frame has been restored by its RTN, or to the end of
-- the run when no call frame is saved. A state that is not
-- running is returned as it stands.
stepOutSource :: Config -> Text -> Int -> Either Text Snapshot
stepOutSource config source count =
  case assemble source of
    Left err -> Left (displayAsmError err)
    Right code ->
      let (state, status) = advance config code count
       in Right
            ( finishSnapshot
                (blocksOf code)
                ( case status of
                    SnapshotRunning -> stepTargetOut config state
                    _ -> (state, status)
                )
            )

-- | The bound on stepping of every kind (SPEC 5.7): no
-- panel state stands past this many steps.
stepCeiling :: Int
stepCeiling = 100000

-- | The state a step over stops at, from a running state.
stepTargetOver :: Config -> MachineState -> (MachineState, SnapshotStatus)
stepTargetOver config state =
  case stateControl state of
    (Ap : _) -> runUntilCalls config (callFrameCount state) state
    (Rap : _) -> runUntilCalls config (callFrameCount state) state
    _ -> runUntil config 1 (const False) state

-- | The state a step out stops at, from a running state:
-- the state in which the call-frame count first falls below
-- the count the state started with. At the top level the
-- count starts at zero and never falls, so the run goes to
-- its end.
stepTargetOut :: Config -> MachineState -> (MachineState, SnapshotStatus)
stepTargetOut config state =
  runUntil
    config
    (stepCeiling - stateSteps state)
    (\next -> callFrameCount next < callFrameCount state)
    state

-- | Step the call the state's control begins with, then
-- keep stepping until the call-frame count is back to the
-- given count: the frame the call saved has been restored.
runUntilCalls :: Config -> Int -> MachineState -> (MachineState, SnapshotStatus)
runUntilCalls config target state =
  runUntil
    config
    (stepCeiling - stateSteps state)
    (\next -> callFrameCount next == target)
    state

-- | Step from a state, at most the given number of steps,
-- until the condition holds of a reached state or the run
-- ends. The condition is checked after each step, never of
-- the starting state.
runUntil ::
  Config ->
  Int ->
  (MachineState -> Bool) ->
  MachineState ->
  (MachineState, SnapshotStatus)
runUntil config budget done state
  | budget <= 0 = (state, SnapshotRunning)
  | otherwise =
      case step config state of
        Left fault -> (state, SnapshotFaulted fault (displayFault fault))
        Right (Halt final value) ->
          (final, SnapshotHalted (displayValue (stateHeap final) value))
        Right (Continue next)
          | done next -> (next, SnapshotRunning)
          | otherwise -> runUntil config (budget - 1) done next

-- | A place a value watch names (SPEC 5.7): the stack at
-- a depth, counting the top as 0, or the environment at a
-- de Bruijn index.
data WatchPlace
  = WatchStack Int
  | WatchEnv Int
  deriving (Eq, Show)

-- | A watch (SPEC 5.7): an application watch names a block
-- of the program and optionally the argument value that
-- narrows it; a value watch names a place and the value it
-- must hold. Values are in readback form, compared as the
-- notation of SPEC 6.2 reads them.
data Watch
  = ApplicationWatch Text (Maybe ReadValue)
  | ValueWatch WatchPlace ReadValue
  deriving (Eq, Show)

-- | Parse a watch text against a program's blocks, named
-- as the assembler keeps them. The forms are the panel's:
-- a block name, optionally followed by the argument value;
-- or a place - S n or E n - followed by the value. A
-- refusal is a display line: the shape is malformed, the
-- block is not the program's, or the value does not parse.
parseWatch :: [(Text, Code)] -> Text -> Either Text Watch
parseWatch blocks text =
  case Text.words (Text.strip text) of
    [] -> Left "ERROR: BAD WATCH"
    ("S" : rest) -> placeWatch WatchStack rest
    ("E" : rest) -> placeWatch WatchEnv rest
    (name : rest) ->
      case lookup name blocks of
        Nothing -> Left ("ERROR: NO SUCH BLOCK " <> name)
        Just _ ->
          case rest of
            [] -> Right (ApplicationWatch name Nothing)
            _ -> argumentWatch name (Text.unwords rest)
  where
    placeWatch place rest =
      case rest of
        (indexText : valueParts@(_ : _)) ->
          case parseIndex indexText of
            Nothing -> Left "ERROR: BAD WATCH"
            Just index ->
              case parseValueText (Text.unwords valueParts) of
                Nothing -> Left "ERROR: BAD VALUE"
                Just value -> Right (ValueWatch (place index) value)
        _ -> Left "ERROR: BAD WATCH"
    argumentWatch name valueText =
      case parseValueText valueText of
        Nothing -> Left "ERROR: BAD VALUE"
        Just value -> Right (ApplicationWatch name (Just value))

-- | Run a program under a watch (SPEC 5.7): replay to the
-- given step count, then step until the watch stops the
-- run, the run ends, or the ceiling of the call-wise steps
-- is reached, and answer with the snapshot there. A state
-- the replay already ended is answered as it stands.
watchRunSource :: Config -> Text -> Int -> Text -> Either Text Snapshot
watchRunSource config source steps watchText = do
  code <- first displayAsmError (assemble source)
  blocks <- first displayAsmError (assembleBlocks source)
  watch <- parseWatch blocks watchText
  let (state, status) = advance config code steps
  pure $
    finishSnapshot (blocksOf code) $
      case status of
        SnapshotRunning -> runWatch config watch blocks state
        _ -> (state, status)

-- | A watch run as the bridge asks for it: the query text
-- packs the step count and the watch text ("<steps>
-- <watch>"), split once here; a count that does not parse
-- is refused like a malformed watch.
watchRunQuery :: Config -> Text -> Text -> Either Text Snapshot
watchRunQuery config source query =
  case Text.break (== ' ') query of
    (stepsText, rest) ->
      case parseIndex stepsText of
        Nothing -> Left "ERROR: BAD WATCH"
        Just steps -> watchRunSource config source steps (Text.strip rest)

-- | Step a state until a watch stops it, the run ends, or
-- the budget runs out: the state the movement answers
-- with, and its status.
runWatch ::
  Config -> Watch -> [(Text, Code)] -> MachineState -> (MachineState, SnapshotStatus)
runWatch config watch blocks = go stepCeiling
  where
    go budget state
      | watchHit watch blocks state = (state, SnapshotRunning)
      | budget <= 0 = (state, SnapshotRunning)
      | otherwise =
          case step config state of
            Left fault ->
              (state, SnapshotFaulted fault (displayFault fault))
            Right (Halt final value) ->
              (final, SnapshotHalted (displayValue (stateHeap final) value))
            Right (Continue next) -> go (budget - 1) next

-- | Whether a state is where a watch stops (SPEC 5.7):
-- for an application watch, the head instruction is an AP
-- or a RAP applying the watched block's closure, with the
-- argument matching when the watch names one; for a value
-- watch, the named place holds the value.
watchHit :: Watch -> [(Text, Code)] -> MachineState -> Bool
watchHit watch blocks state =
  case watch of
    ApplicationWatch label expected ->
      case stateControl state of
        (Ap : _) -> applies
        (Rap : _) -> applies
        _ -> False
      where
        applies =
          case stateStack state of
            (VClosure addr : rest) ->
              case fetchCell addr (stateHeap state) of
                Just (ClosureCell code _) ->
                  lookup label blocks == Just code && argumentMatches rest
                _ -> False
            _ -> False
        argumentMatches rest =
          case expected of
            Nothing -> True
            Just wanted ->
              case rest of
                (arg : _) -> readBack (stateHeap state) arg == wanted
                [] -> False
    ValueWatch place wanted ->
      placeValue place state == Just wanted

-- | The value a watch place names in a state, read back,
-- if the place has one.
placeValue :: WatchPlace -> MachineState -> Maybe ReadValue
placeValue place state =
  fmap (readBack (stateHeap state)) $
    case place of
      WatchStack depth -> atIndex (stateStack state) depth
      WatchEnv index -> lookupEnv (stateHeap state) index (stateEnv state)

-- | The call frames a state's dump holds: AP and RAP save
-- one each, RTN restores one, and SEL's branch frames do
-- not count.
callFrameCount :: MachineState -> Int
callFrameCount state = length (filter isCallFrame (stateDump state))
  where
    isCallFrame (CallFrame {}) = True
    isCallFrame (ControlFrame _) = False

-- | Snapshot a stepped outcome: a fault's step count
-- includes the faulting instruction (5.7), which the state
-- before it does not count.
finishSnapshot :: [(Text, Code)] -> (MachineState, SnapshotStatus) -> Snapshot
finishSnapshot blocks (state, status@(SnapshotFaulted _ _)) =
  snapshotOf blocks status state (stateSteps state + 1)
finishSnapshot blocks (state, status) =
  snapshotOf blocks status state (stateSteps state)

-- | A program's blocks with their canonical names, for the
-- listing mark. Assembled code always has them; the empty
-- fallback is unreachable and only keeps the function total.
blocksOf :: Code -> [(Text, Code)]
blocksOf code =
  case programBlocks code of
    Right blocks -> blocks
    Left _ -> []

-- | The place a control list continues a program: the first
-- block, in disassembly order, and the first offset in it,
-- whose instruction list the control list is a suffix of.
-- An empty control list continues nothing.
locateControl :: [(Text, Code)] -> Code -> Maybe (Text, Int)
locateControl _ [] = Nothing
locateControl blocks control =
  listToMaybe
    [ (name, offset)
    | (name, block) <- blocks,
      offset <- [0 .. length block - length control],
      drop offset block == control
    ]

-- | Render a machine state as a snapshot with the given
-- status and step count.
snapshotOf :: [(Text, Code)] -> SnapshotStatus -> MachineState -> Int -> Snapshot
snapshotOf blocks status state steps =
  Snapshot
    { snapshotStatus = status,
      snapshotSteps = steps,
      snapshotCells = heapSize heap,
      snapshotStack = map valueText (stateStack state),
      snapshotEnv = envTexts heap (stateEnv state),
      snapshotControl = map (instructionText heap) (stateControl state),
      snapshotDump = map (frameSnapshotOf heap) (stateDump state),
      snapshotAt = locateControl blocks (stateControl state)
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
    Time -> "TIME"
    Beep -> "BEEP"
    Show -> "SHOW"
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
      <> atLines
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
    atLines =
      case snapshotAt snap of
        Just (name, offset) -> ["AT " <> name <> " " <> Text.pack (show offset)]
        Nothing -> []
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
