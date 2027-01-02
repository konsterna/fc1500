-- | The SECD machine core (SPEC section 1): a pure step function
-- over an explicit machine state, with the step counter and the
-- heap cell budget as specified behavior. The heap is explicit
-- (ADR 0006) and a copying garbage collector (SPEC 1.5) runs at
-- allocation points when the heap is full.
module Fc1500.Machine
  ( Config (..),
    defaultConfig,
    defaultCellBudget,
    expandedConfig,
    expandedCellBudget,
    Fault (..),
    SoundEvent (..),
    Outcome (..),
    MachineState (..),
    DumpFrame (..),
    StepResult (..),
    initialState,
    lookupEnv,
    step,
    runMachine,
  )
where

import Control.Monad.State.Strict (State, gets, modify, runState)
import Data.IntMap.Strict (IntMap)
import qualified Data.IntMap.Strict as IntMap
import Fc1500.Heap
  ( Cell (..),
    Heap,
    ReadValue (..),
    allocCell,
    emptyHeap,
    fetchCell,
    heapSize,
    readBack,
    updateCell,
    valuesEqual,
  )
import Fc1500.Value
  ( Addr (..),
    Code,
    Env (..),
    Instruction (..),
    Value (..),
    isLiteral,
  )

-- | The run configuration: the budgets of SPEC 1.4 and the
-- run's clock reading.
data Config = Config
  { -- | The heap cell budget (SPEC 1.2).
    configCellBudget :: Int,
    -- | The optional reduction step budget.
    configStepBudget :: Maybe Int,
    -- | The clock reading for the run: the seconds since
    -- midnight the machine's clock showed when the run began
    -- (SPEC 1.4). Fixed for the whole run; TIME pushes it.
    configClock :: Integer
  }
  deriving (Eq, Show)

-- | The default cell budget: the 2.6 KB user area of the real
-- machine, expressed as cells (SPEC 1.2).
defaultCellBudget :: Int
defaultCellBudget = 1300

-- | The default configuration: the default cell budget, no
-- step budget, and a clock reading of zero (midnight).
defaultConfig :: Config
defaultConfig =
  Config
    { configCellBudget = defaultCellBudget,
      configStepBudget = Nothing,
      configClock = 0
    }

-- | The cell budget with the heap expansion module fitted
-- (SPEC 5.8): four times the built-in heap.
expandedCellBudget :: Int
expandedCellBudget = 5200

-- | The configuration with the heap expansion module fitted
-- (SPEC 5.8): the expanded cell budget, and nothing else
-- different.
expandedConfig :: Config
expandedConfig =
  Config
    { configCellBudget = expandedCellBudget,
      configStepBudget = Nothing,
      configClock = 0
    }

-- | A named machine fault (SPEC 1.4). Every way a run can fail
-- is one of these values; the machine never fails with an
-- unspecified error.
data Fault
  = -- | An instruction needed more values than the stack held.
    StackUnderflow Instruction
  | -- | AP or RAP found this value where a closure was required.
    AppliedNonClosure Value
  | -- | CAR found this value where a pair was required.
    CarOfNonPair Value
  | -- | CDR found this value where a pair was required.
    CdrOfNonPair Value
  | -- | An arithmetic or comparison instruction found this value
    -- where an integer was required.
    NotAnInteger Instruction Value
  | -- | SEL found this value where a boolean was required.
    NotABoolean Value
  | -- | SHOW found this value, which is not a picture: a
    -- proper list of exactly seven integers (SPEC 1.4).
    NotAPicture Value
  | -- | DIV or REM with a zero divisor.
    DivisionByZero
  | -- | LD with this index, outside the environment.
    EnvironmentIndexOutOfRange Int
  | -- | LDC with a constant that is not a literal.
    NonLiteralConstant Value
  | -- | RAP without the dummy placeholder at the head of both
    -- the closure's environment and the current environment.
    RapWithoutDummy
  | -- | JOIN with no control frame on the dump.
    JoinWithoutControlFrame
  | -- | RTN whose top dump frame is a control frame: a branch
    -- must be left through JOIN.
    ReturnInsideBranch
  | -- | Control ran off the end of a branch without JOIN.
    MissingJoin
  | -- | The machine reached a halt with an empty stack.
    HaltWithEmptyStack
  | -- | The cell budget (SPEC 1.2) is exhausted: the live cells
    -- alone fill the heap.
    CellBudgetExhausted
  | -- | The step budget (SPEC 1.4) is exhausted.
    StepBudgetExhausted
  deriving (Eq, Show)

-- | One recorded sound (SPEC 1.4): a pitch, in hertz, and
-- a length, in milliseconds, as BEEP was given them.
data SoundEvent = SoundEvent
  { soundPitch :: Integer,
    soundLength :: Integer
  }
  deriving (Eq, Show)

-- | The result of a run: the halted value or the fault, with the
-- counters of SPEC 1.4 and, on a halt, the final heap, against
-- which the halted value can be read back (ADR 0006), the
-- sound log the run recorded (ADR 0019), and the picture the
-- run was shown, if any (ADR 0020).
data Outcome
  = -- | The machine halted with a value.
    Halted
      { outcomeValue :: Value,
        outcomeSteps :: Int,
        outcomeCells :: Int,
        outcomeHeap :: Heap,
        outcomeSounds :: [SoundEvent],
        outcomePicture :: Maybe [Integer]
      }
  | -- | The machine faulted.
    Faulted
      { outcomeFault :: Fault
      }
  deriving (Eq, Show)

-- | A frame saved on the dump.
data DumpFrame
  = -- | A call frame saved by AP or RAP: the caller's stack,
    -- environment and control list.
    CallFrame [Value] Env Code
  | -- | A control frame saved by SEL: the control list to resume
    -- at JOIN.
    ControlFrame Code
  deriving (Eq, Show)

-- | The four SECD registers, the heap, the step counter,
-- the sound log (SPEC 1.4), held newest first and reported
-- in recording order by the run's outcome, and the shown
-- picture's row masks, once the run has been shown one.
data MachineState = MachineState
  { stateStack :: [Value],
    stateEnv :: Env,
    stateControl :: Code,
    stateDump :: [DumpFrame],
    stateHeap :: Heap,
    stateSteps :: Int,
    stateSounds :: [SoundEvent],
    statePicture :: Maybe [Integer]
  }
  deriving (Eq, Show)

-- | The initial state for a program: empty stack, environment,
-- dump and heap, a zeroed step counter, an empty sound log
-- and no picture.
initialState :: Code -> MachineState
initialState code =
  MachineState
    { stateStack = [],
      stateEnv = EmptyEnv,
      stateControl = code,
      stateDump = [],
      stateHeap = emptyHeap,
      stateSteps = 0,
      stateSounds = [],
      statePicture = Nothing
    }

-- | What one step can do: continue with a new state, or halt
-- with a value. The state carried by a halt is the final state,
-- so its counters are the run's counters.
data StepResult
  = Continue MachineState
  | Halt MachineState Value

-- | Run a program to its outcome under a configuration.
runMachine :: Config -> Code -> Outcome
runMachine config code = loop (initialState code)
  where
    loop state =
      case step config state of
        Left fault -> Faulted fault
        Right (Halt finalState value) ->
          Halted
            value
            (stateSteps finalState)
            (heapSize (stateHeap finalState))
            (stateHeap finalState)
            (reverse (stateSounds finalState))
            (statePicture finalState)
        Right (Continue next) -> loop next

-- | Advance the machine by one instruction. The step budget is
-- checked before the instruction executes; every executed
-- instruction, including STOP and a halting RTN, counts as one
-- step.
step :: Config -> MachineState -> Either Fault StepResult
step config state =
  case stateControl state of
    -- Running off the end executes no instruction, so the step
    -- budget, which bounds executed instructions, does not apply
    -- to it (SPEC 1.4).
    [] -> stepExhaustedControl state
    instruction : rest
      | stepBudgetExceeded -> Left StepBudgetExhausted
      | otherwise ->
          execute config instruction rest (state {stateSteps = stateSteps state + 1})
  where
    stepBudgetExceeded =
      case configStepBudget config of
        Nothing -> False
        Just budget -> stateSteps state >= budget

-- | Control is empty: restore the top call frame like RTN, halt
-- if there is none, fault inside a branch (SPEC 1.3). No
-- instruction executes, so no step is counted.
stepExhaustedControl :: MachineState -> Either Fault StepResult
stepExhaustedControl state =
  case stateDump state of
    [] -> haltFromStack state
    CallFrame savedStack savedEnv savedControl : dump ->
      case stateStack state of
        [] -> Left (StackUnderflow Rtn)
        value : _ ->
          Right
            ( Continue
                state
                  { stateStack = value : savedStack,
                    stateEnv = savedEnv,
                    stateControl = savedControl,
                    stateDump = dump
                  }
            )
    ControlFrame _ : _ -> Left MissingJoin

-- | Halt with the value on top of the stack.
haltFromStack :: MachineState -> Either Fault StepResult
haltFromStack state =
  case stateStack state of
    [] -> Left HaltWithEmptyStack
    value : _ -> Right (Halt state value)

-- | Continue with a state, as a step result.
continue :: MachineState -> Either Fault StepResult
continue state = Right (Continue state)

-- | The row masks of a picture value (SPEC 1.4): a proper
-- list of exactly seven integers, read back through the
-- heap. Any other value is not a picture.
pictureRows :: Heap -> Value -> Maybe [Integer]
pictureRows heap value =
  case readBack heap value of
    RPair
      (RInt r0)
      ( RPair
          (RInt r1)
          ( RPair
              (RInt r2)
              ( RPair
                  (RInt r3)
                  ( RPair
                      (RInt r4)
                      (RPair (RInt r5) (RPair (RInt r6) RNil))
                  )
              )
          )
        ) -> Just [r0, r1, r2, r3, r4, r5, r6]
    _ -> Nothing

-- | Make room for one more cell: if the heap is full, collect
-- (SPEC 1.5); if the live cells alone still fill it, fault.
-- Collection remaps every address in the state, so callers
-- re-read their operands from the returned state.
ensureRoom :: Config -> MachineState -> Either Fault MachineState
ensureRoom config state
  | heapSize (stateHeap state) < configCellBudget config = Right state
  | otherwise =
      let collected = collectGarbage state
       in if heapSize (stateHeap collected) < configCellBudget config
            then Right collected
            else Left CellBudgetExhausted

-- | Execute one instruction; the state's step counter has
-- already been incremented by 'step'.
execute :: Config -> Instruction -> Code -> MachineState -> Either Fault StepResult
execute config instruction rest state =
  case instruction of
    Ldc value
      | isLiteral value -> continue state {stateStack = value : stateStack state, stateControl = rest}
      | otherwise -> Left (NonLiteralConstant value)
    Ld index ->
      case lookupEnv (stateHeap state) index (stateEnv state) of
        Nothing -> Left (EnvironmentIndexOutOfRange index)
        Just value -> continue state {stateStack = value : stateStack state, stateControl = rest}
    Ldf code -> do
      room <- ensureRoom config state
      let (addr, heap') = allocCell (ClosureCell code (stateEnv room)) (stateHeap room)
      continue
        room
          { stateHeap = heap',
            stateStack = VClosure addr : stateStack room,
            stateControl = rest
          }
    Dum -> do
      room <- ensureRoom config state
      let (addr, heap') = allocCell (EnvCell VDummy (stateEnv room)) (stateHeap room)
      continue
        room
          { stateHeap = heap',
            stateEnv = EnvAt addr,
            stateControl = rest
          }
    Ap -> apply config state rest False
    Rap -> apply config state rest True
    Rtn ->
      case stateStack state of
        [] -> Left (StackUnderflow Rtn)
        value : _ ->
          case stateDump state of
            [] -> Right (Halt state value)
            CallFrame savedStack savedEnv savedControl : dump ->
              Right
                ( Continue
                    state
                      { stateStack = value : savedStack,
                        stateEnv = savedEnv,
                        stateControl = savedControl,
                        stateDump = dump
                      }
                )
            ControlFrame _ : _ -> Left ReturnInsideBranch
    Sel thenCode elseCode ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          case value of
            VBool True -> select state stack' rest thenCode
            VBool False -> select state stack' rest elseCode
            _ -> Left (NotABoolean value)
    Join ->
      case stateDump state of
        ControlFrame savedControl : dump ->
          continue state {stateControl = savedControl, stateDump = dump}
        _ -> Left JoinWithoutControlFrame
    Add -> integerBinOp instruction AddOp state rest
    Sub -> integerBinOp instruction SubOp state rest
    Mul -> integerBinOp instruction MulOp state rest
    Div -> integerBinOp instruction DivOp state rest
    Rem -> integerBinOp instruction RemOp state rest
    Eq ->
      case stateStack state of
        top : below : stack' ->
          continue
            state
              { stateStack = VBool (valuesEqual (stateHeap state) below top) : stack',
                stateControl = rest
              }
        _ -> Left (StackUnderflow instruction)
    Lt -> integerBinOp instruction LtOp state rest
    Gt -> integerBinOp instruction GtOp state rest
    Cons ->
      case stateStack state of
        _ : _ : _ -> do
          room <- ensureRoom config state
          case stateStack room of
            headValue : tailValue : stack' ->
              let (addr, heap') =
                    allocCell (ConsCell headValue tailValue) (stateHeap room)
               in continue
                    room
                      { stateHeap = heap',
                        stateStack = VPair addr : stack',
                        stateControl = rest
                      }
            _ -> Left (StackUnderflow instruction)
        _ -> Left (StackUnderflow instruction)
    Car ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          case fetchPair (stateHeap state) value of
            Just (headValue, _) ->
              continue state {stateStack = headValue : stack', stateControl = rest}
            Nothing -> Left (CarOfNonPair value)
    Cdr ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          case fetchPair (stateHeap state) value of
            Just (_, tailValue) ->
              continue state {stateStack = tailValue : stack', stateControl = rest}
            Nothing -> Left (CdrOfNonPair value)
    Atom ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          continue
            state
              { stateStack = VBool (not (isPair value)) : stack',
                stateControl = rest
              }
    Time ->
      continue
        state
          { stateStack = VInt (configClock config) : stateStack state,
            stateControl = rest
          }
    Beep ->
      case stateStack state of
        top : below : stack' ->
          case (below, top) of
            (VInt pitch, VInt len) ->
              continue
                state
                  { stateStack = stack',
                    stateControl = rest,
                    stateSounds = SoundEvent pitch len : stateSounds state
                  }
            (VInt _, _) -> Left (NotAnInteger instruction top)
            (_, _) -> Left (NotAnInteger instruction below)
        _ -> Left (StackUnderflow instruction)
    Show ->
      case stateStack state of
        value : _ ->
          case pictureRows (stateHeap state) value of
            Just rows ->
              continue
                state
                  { stateControl = rest,
                    statePicture = Just rows
                  }
            Nothing -> Left (NotAPicture value)
        [] -> Left (StackUnderflow instruction)
    Stop -> haltFromStack state

-- | Whether a value is a pair.
isPair :: Value -> Bool
isPair value =
  case value of
    VPair _ -> True
    _ -> False

-- | The components of the pair a value references, if it
-- references a pair cell in this heap.
fetchPair :: Heap -> Value -> Maybe (Value, Value)
fetchPair heap value =
  case value of
    VPair addr ->
      case fetchCell addr heap of
        Just (ConsCell headValue tailValue) -> Just (headValue, tailValue)
        _ -> Nothing
    _ -> Nothing

-- | Look up a de Bruijn index in the environment chain.
lookupEnv :: Heap -> Int -> Env -> Maybe Value
lookupEnv heap index env
  | index < 0 = Nothing
  | otherwise =
      case env of
        EmptyEnv -> Nothing
        EnvAt addr ->
          case fetchCell addr heap of
            Just (EnvCell value restEnv)
              | index == 0 -> Just value
              | otherwise -> lookupEnv heap (index - 1) restEnv
            _ -> Nothing

-- | SEL: save the rest of the control list as a control frame
-- and continue with the chosen branch.
select :: MachineState -> [Value] -> Code -> Code -> Either Fault StepResult
select state stack' rest branch =
  continue
    state
      { stateStack = stack',
        stateControl = branch,
        stateDump = ControlFrame rest : stateDump state
      }

-- | The code and environment of the closure a value references,
-- if it references a closure cell in this heap.
fetchClosure :: Heap -> Value -> Either Fault (Code, Env)
fetchClosure heap value =
  case value of
    VClosure addr ->
      case fetchCell addr heap of
        Just (ClosureCell code env) -> Right (code, env)
        _ -> Left (AppliedNonClosure value)
    _ -> Left (AppliedNonClosure value)

-- | AP and RAP: the stack holds, from the top, a closure and
-- below it the argument. The call costs 1 cell for the
-- environment extension. Collection may run first (the operands
-- are re-read from the collected state), and for RAP the
-- recursive knot is tied in the heap before the call.
apply :: Config -> MachineState -> Code -> Bool -> Either Fault StepResult
apply config state rest recursive = do
  room <- ensureRoom config state
  case stateStack room of
    closureValue : argument : stack' ->
      case fetchClosure (stateHeap room) closureValue of
        Left fault -> Left fault
        Right (code, closureEnv) -> do
          heapAfterPatch <-
            if recursive
              then patchDummy room closureValue closureEnv
              else Right (stateHeap room)
          let (envAddr, heap') =
                allocCell (EnvCell argument closureEnv) heapAfterPatch
          continue
            room
              { stateHeap = heap',
                stateStack = [],
                stateEnv = EnvAt envAddr,
                stateControl = code,
                stateDump =
                  CallFrame stack' (stateEnv room) rest : stateDump room
              }
    _ -> Left (StackUnderflow (if recursive then Rap else Ap))

-- | RAP's knot-tying write (SPEC 1.5): the head environment
-- cell of the closure's environment must hold the dummy, and
-- the current environment must also begin with a dummy; the
-- closure's dummy is replaced by the recursive closure itself.
patchDummy :: MachineState -> Value -> Env -> Either Fault Heap
patchDummy state closureValue closureEnv =
  case closureEnv of
    EnvAt dummyAddr ->
      case fetchCell dummyAddr heap of
        Just (EnvCell VDummy tailEnv) ->
          case stateEnv state of
            EnvAt currentAddr ->
              case fetchCell currentAddr heap of
                Just (EnvCell VDummy _) ->
                  Right (updateCell dummyAddr (EnvCell closureValue tailEnv) heap)
                _ -> Left RapWithoutDummy
            EmptyEnv -> Left RapWithoutDummy
        _ -> Left RapWithoutDummy
    EmptyEnv -> Left RapWithoutDummy
  where
    heap = stateHeap state

-- | The copying collector (SPEC 1.5): copy every cell reachable
-- from the registers into a fresh heap and continue in the
-- compacted heap. The forwarding table is filled before a
-- cell's contents are copied, so cycles — the recursive knot
-- above all — copy as cycles.
collectGarbage :: MachineState -> MachineState
collectGarbage state =
  let initial =
        CopyState
          { copySource = stateHeap state,
            copyForward = IntMap.empty,
            copyTarget = emptyHeap
          }
      ((stack', env', dump'), final) =
        runState copyRegisters initial
   in state
        { stateStack = stack',
          stateEnv = env',
          stateDump = dump',
          stateHeap = copyTarget final
        }
  where
    copyRegisters = do
      stack' <- traverse copyValue (stateStack state)
      env' <- copyEnv (stateEnv state)
      dump' <- traverse copyFrame (stateDump state)
      pure (stack', env', dump')

-- | The copier's working state: the source heap, the forwarding
-- table from old to new addresses, and the heap being built.
data CopyState = CopyState
  { copySource :: Heap,
    copyForward :: IntMap Addr,
    copyTarget :: Heap
  }

-- | Copy a frame of the dump.
copyFrame :: DumpFrame -> State CopyState DumpFrame
copyFrame frame =
  case frame of
    CallFrame stack env code ->
      CallFrame <$> traverse copyValue stack <*> copyEnv env <*> pure code
    ControlFrame code -> pure (ControlFrame code)

-- | Copy an environment chain.
copyEnv :: Env -> State CopyState Env
copyEnv env =
  case env of
    EmptyEnv -> pure EmptyEnv
    EnvAt addr -> EnvAt <$> copyCell addr

-- | Copy a value: references are forwarded to the copied cell;
-- every other value is its own copy.
copyValue :: Value -> State CopyState Value
copyValue value =
  case value of
    VPair addr -> VPair <$> copyCell addr
    VClosure addr -> VClosure <$> copyCell addr
    _ -> pure value

-- | Copy the cell at an address, or return its forwarding if
-- it was already copied. The new address is reserved and the
-- forwarding recorded before the contents are copied, which is
-- what lets a cycle copy as a cycle.
copyCell :: Addr -> State CopyState Addr
copyCell addr@(Addr raw) = do
  forward <- gets copyForward
  case IntMap.lookup raw forward of
    Just newAddr -> pure newAddr
    Nothing -> do
      source <- gets copySource
      case fetchCell addr source of
        -- A reference with no cell in the source heap cannot
        -- arise from a machine run; it is carried over as is.
        Nothing -> pure addr
        Just cell -> do
          target <- gets copyTarget
          let (newAddr, target') =
                allocCell (EnvCell VDummy EmptyEnv) target
          modify
            ( \working ->
                working
                  { copyForward = IntMap.insert raw newAddr (copyForward working),
                    copyTarget = target'
                  }
            )
          copied <- copyCellContents cell
          modify
            ( \working ->
                working {copyTarget = updateCell newAddr copied (copyTarget working)}
            )
          pure newAddr

-- | Copy a cell's contents, forwarding every reference in it.
copyCellContents :: Cell -> State CopyState Cell
copyCellContents cell =
  case cell of
    ConsCell headValue tailValue ->
      ConsCell <$> copyValue headValue <*> copyValue tailValue
    ClosureCell code env -> ClosureCell code <$> copyEnv env
    EnvCell value restEnv -> EnvCell <$> copyValue value <*> copyEnv restEnv

-- | The integer binary operations, as data, so one checked
-- implementation serves all of them.
data IntegerOp
  = AddOp
  | SubOp
  | MulOp
  | DivOp
  | RemOp
  | LtOp
  | GtOp

-- | Pop two integers (the deeper one is the left operand) and
-- push the result of the operation.
integerBinOp :: Instruction -> IntegerOp -> MachineState -> Code -> Either Fault StepResult
integerBinOp instruction op state rest =
  case stateStack state of
    top : below : stack' ->
      case (below, top) of
        (VInt left, VInt right) ->
          case applyIntegerOp op left right of
            Left fault -> Left fault
            Right value ->
              continue
                state
                  { stateStack = value : stack',
                    stateControl = rest
                  }
        (VInt _, _) -> Left (NotAnInteger instruction top)
        (_, _) -> Left (NotAnInteger instruction below)
    _ -> Left (StackUnderflow instruction)

-- | Apply an integer operation to two integers.
applyIntegerOp :: IntegerOp -> Integer -> Integer -> Either Fault Value
applyIntegerOp op left right =
  case op of
    AddOp -> Right (VInt (left + right))
    SubOp -> Right (VInt (left - right))
    MulOp -> Right (VInt (left * right))
    DivOp
      | right == 0 -> Left DivisionByZero
      | otherwise -> Right (VInt (left `div` right))
    RemOp
      | right == 0 -> Left DivisionByZero
      | otherwise -> Right (VInt (left `mod` right))
    LtOp -> Right (VBool (left < right))
    GtOp -> Right (VBool (left > right))
