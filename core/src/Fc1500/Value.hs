-- | Values and instructions of the FC-1500 machine (SPEC
-- section 1). The two types are mutually recursive — a value can
-- be a closure over code, and the LDC instruction carries a
-- value — so they live in one module.
module Fc1500.Value
  ( Value (..),
    Instruction (..),
    Env,
    Code,
    isLiteral,
  )
where

import Data.Text (Text)

-- | The environment: a flat list of values, addressed by de
-- Bruijn index (0 is the most recently bound value).
type Env = [Value]

-- | A list of instructions: a closure body, a branch, or a whole
-- program.
type Code = [Instruction]

-- | A machine value (SPEC 1.1).
data Value
  = -- | An integer; unbounded in this specification.
    VInt Integer
  | -- | A boolean.
    VBool Bool
  | -- | A text string.
    VText Text
  | -- | The empty list.
    VNil
  | -- | A pair of values: head and tail.
    VCons Value Value
  | -- | A closure: code over the environment it was created in.
    VClosure Code Env
  | -- | The dummy placeholder written by DUM and consumed by
    -- RAP. It appears only inside environments, never as a
    -- program value.
    VDummy
  deriving (Eq, Show)

-- | A machine instruction (SPEC 1.3). The assembler that reads
-- and writes these as text is issue #14; here they are data.
data Instruction
  = -- | Push a literal constant (see 'isLiteral').
    Ldc Value
  | -- | Push the environment value at the given de Bruijn index.
    Ld Int
  | -- | Push a closure of the given code over the current
    -- environment. Costs 1 cell.
    Ldf Code
  | -- | Push the dummy placeholder onto the environment.
    Dum
  | -- | Apply the closure on top of the stack to the argument
    -- below it. Costs 1 cell.
    Ap
  | -- | Like 'Ap', tying the recursive knot through the dummy
    -- placeholder written by 'Dum'. Costs 1 cell.
    Rap
  | -- | Return a value to the top call frame, or halt if there
    -- is none.
    Rtn
  | -- | Pop a boolean and continue with the first code list if
    -- it is true, the second if it is false, saving the rest of
    -- the control list as a control frame.
    Sel Code Code
  | -- | Resume the control list saved by 'Sel'.
    Join
  | -- | Integer addition.
    Add
  | -- | Integer subtraction: the deeper value minus the top.
    Sub
  | -- | Integer multiplication.
    Mul
  | -- | Floor division: the deeper value divided by the top.
    Div
  | -- | The remainder of floor division.
    Rem
  | -- | Structural equality of two values.
    Eq
  | -- | Integer less-than: the deeper value against the top.
    Lt
  | -- | Integer greater-than: the deeper value against the top.
    Gt
  | -- | Pop the head (top) and the tail below it, push the pair.
    -- Costs 1 cell.
    Cons
  | -- | Push the head of the pair on top of the stack.
    Car
  | -- | Push the tail of the pair on top of the stack.
    Cdr
  | -- | Push whether the value on top of the stack is not a pair.
    Atom
  | -- | Halt with the value on top of the stack.
    Stop
  deriving (Eq, Show)

-- | Whether a value may appear as an LDC constant: integers,
-- booleans, text and nil only (SPEC 1.3).
isLiteral :: Value -> Bool
isLiteral value =
  case value of
    VInt _ -> True
    VBool _ -> True
    VText _ -> True
    VNil -> True
    VCons _ _ -> False
    VClosure _ _ -> False
    VDummy -> False
