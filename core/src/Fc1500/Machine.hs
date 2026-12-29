-- | The SECD machine core (SPEC section 1): a pure step function
-- over an explicit machine state, with the step counter and the
-- heap cell budget as specified behaviour. Garbage collection
-- (SPEC 1.5) is issue #13; until then an exhausted cell budget
-- faults even if some cells are unreachable.
module Fc1500.Machine
  ( Config (..),
    defaultConfig,
    defaultCellBudget,
    Fault (..),
    Outcome (..),
    MachineState (..),
    DumpFrame (..),
    initialState,
    step,
    runMachine,
  )
where

import Fc1500.Value (Code, Env, Instruction (..), Value (..), isLiteral)

-- | The run configuration: the budgets of SPEC 1.4.
data Config = Config
  { -- | The heap cell budget (SPEC 1.2).
    configCellBudget :: Int,
    -- | The optional reduction step budget.
    configStepBudget :: Maybe Int
  }
  deriving (Eq, Show)

-- | The default cell budget: the 2.6 KB user area of the real
-- machine, expressed as cells (SPEC 1.2).
defaultCellBudget :: Int
defaultCellBudget = 1300

-- | The default configuration: the default cell budget and no
-- step budget.
defaultConfig :: Config
defaultConfig =
  Config
    { configCellBudget = defaultCellBudget,
      configStepBudget = Nothing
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
  | -- | The cell budget (SPEC 1.2) is exhausted.
    CellBudgetExhausted
  | -- | The step budget (SPEC 1.4) is exhausted.
    StepBudgetExhausted
  deriving (Eq, Show)

-- | The result of a run: the halted value or the fault, with the
-- counters of SPEC 1.4.
data Outcome
  = -- | The machine halted with a value.
    Halted
      { outcomeValue :: Value,
        outcomeSteps :: Int,
        outcomeCells :: Int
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

-- | The four SECD registers and the two counters.
data MachineState = MachineState
  { stateStack :: [Value],
    stateEnv :: Env,
    stateControl :: Code,
    stateDump :: [DumpFrame],
    stateSteps :: Int,
    stateCells :: Int
  }
  deriving (Eq, Show)

-- | The initial state for a program: empty stack, environment
-- and dump, zeroed counters.
initialState :: Code -> MachineState
initialState code =
  MachineState
    { stateStack = [],
      stateEnv = [],
      stateControl = code,
      stateDump = [],
      stateSteps = 0,
      stateCells = 0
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
          Halted value (stateSteps finalState) (stateCells finalState)
        Right (Continue next) -> loop next

-- | Advance the machine by one instruction. The step budget is
-- checked before the instruction executes; every executed
-- instruction, including STOP and a halting RTN, counts as one
-- step.
step :: Config -> MachineState -> Either Fault StepResult
step config state
  | stepBudgetExceeded = Left StepBudgetExhausted
  | otherwise =
      case stateControl state of
        [] -> stepExhaustedControl state
        instruction : rest ->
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

-- | Allocate cells against the configuration's cell budget.
allocate :: Config -> Int -> MachineState -> Either Fault MachineState
allocate config count state
  | stateCells state + count > configCellBudget config = Left CellBudgetExhausted
  | otherwise = Right state {stateCells = stateCells state + count}

-- | Continue with a state, as a step result.
continue :: MachineState -> Either Fault StepResult
continue state = Right (Continue state)

-- | Execute one instruction; the state's step counter has
-- already been incremented by 'step'.
execute :: Config -> Instruction -> Code -> MachineState -> Either Fault StepResult
execute config instruction rest state =
  case instruction of
    Ldc value
      | isLiteral value -> continue state {stateStack = value : stateStack state, stateControl = rest}
      | otherwise -> Left (NonLiteralConstant value)
    Ld index ->
      case lookupEnv index (stateEnv state) of
        Nothing -> Left (EnvironmentIndexOutOfRange index)
        Just value -> continue state {stateStack = value : stateStack state, stateControl = rest}
    Ldf code -> do
      allocated <- allocate config 1 state
      continue
        allocated
          { stateStack = VClosure code (stateEnv allocated) : stateStack allocated,
            stateControl = rest
          }
    Dum ->
      continue state {stateEnv = VDummy : stateEnv state, stateControl = rest}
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
              { stateStack = VBool (below == top) : stack',
                stateControl = rest
              }
        _ -> Left (StackUnderflow instruction)
    Lt -> integerBinOp instruction LtOp state rest
    Gt -> integerBinOp instruction GtOp state rest
    Cons ->
      case stateStack state of
        headValue : tailValue : stack' -> do
          allocated <- allocate config 1 state
          continue
            allocated
              { stateStack = VCons headValue tailValue : stack',
                stateControl = rest
              }
        _ -> Left (StackUnderflow instruction)
    Car ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          case value of
            VCons headValue _ ->
              continue state {stateStack = headValue : stack', stateControl = rest}
            _ -> Left (CarOfNonPair value)
    Cdr ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          case value of
            VCons _ tailValue ->
              continue state {stateStack = tailValue : stack', stateControl = rest}
            _ -> Left (CdrOfNonPair value)
    Atom ->
      case stateStack state of
        [] -> Left (StackUnderflow instruction)
        value : stack' ->
          continue
            state
              { stateStack = VBool (not (isPair value)) : stack',
                stateControl = rest
              }
    Stop -> haltFromStack state

-- | Whether a value is a pair.
isPair :: Value -> Bool
isPair value =
  case value of
    VCons _ _ -> True
    _ -> False

-- | Look up a de Bruijn index in the environment.
lookupEnv :: Int -> Env -> Maybe Value
lookupEnv index env
  | index < 0 = Nothing
  | otherwise = go index env
  where
    go _ [] = Nothing
    go 0 (value : _) = Just value
    go n (_ : rest) = go (n - 1) rest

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

-- | AP and RAP: the stack holds, from the top, a closure and
-- below it the argument. The call costs 1 cell for the
-- environment extension.
apply :: Config -> MachineState -> Code -> Bool -> Either Fault StepResult
apply config state rest recursive =
  case stateStack state of
    closureValue : argument : stack' ->
      case closureValue of
        VClosure code closureEnv -> do
          callEnv <- buildCallEnv recursive closureValue code closureEnv argument (stateEnv state)
          allocated <- allocate config 1 state
          Right
            ( Continue
                allocated
                  { stateStack = [],
                    stateEnv = callEnv,
                    stateControl = code,
                    stateDump = CallFrame stack' (stateEnv state) rest : stateDump state
                  }
            )
        _ -> Left (AppliedNonClosure closureValue)
    _ -> Left (StackUnderflow (if recursive then Rap else Ap))

-- | Build the environment for a call. For RAP, the dummy at the
-- head of the closure's environment is replaced by the recursive
-- closure itself — a knot tied by laziness — and the current
-- environment must also begin with the dummy.
buildCallEnv :: Bool -> Value -> Code -> Env -> Value -> Env -> Either Fault Env
buildCallEnv recursive _closureValue code closureEnv argument currentEnv
  | not recursive = Right (argument : closureEnv)
  | otherwise =
      case (closureEnv, currentEnv) of
        (VDummy : closureRest, VDummy : _) ->
          let recursiveClosure = VClosure code (recursiveClosure : closureRest)
           in Right (argument : recursiveClosure : closureRest)
        _ -> Left RapWithoutDummy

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
      | otherwise -> Right (VInt (left `rem` right))
    LtOp -> Right (VBool (left < right))
    GtOp -> Right (VBool (left > right))
