-- | The FUNDAMENTAL language's abstract syntax (SPEC
-- section 3.4) and its parse error type (SPEC 3.7). The
-- parser that produces this tree is "Fc1500.Parse"; the
-- compiler that lowers it to the functional assembly of
-- SPEC section 2 is a later module.
module Fc1500.Lang
  ( Definition (..),
    Expr (..),
    BinOp (..),
    ParseError (..),
  )
where

import Data.Text (Text)

-- | A definition of a program (SPEC 3.1, 3.4). Names are
-- held in the canonical uppercase form of SPEC 3.2.
data Definition
  = -- | @LET x = e@: the name x stands for the value of e.
    ValueDef Text Expr
  | -- | @DEF f(x1, ..., xk) = e@: the function f of the
    -- parameters x1 to xk, with body e. A DEF has at least
    -- one parameter; a definition without parameters is a
    -- LET.
    FunctionDef Text [Text] Expr
  deriving (Eq, Show)

-- | An expression (SPEC 3.4).
data Expr
  = -- | An integer literal; integers are unbounded (SPEC 1.1).
    Integer Integer
  | -- | A text literal, with its escapes already decoded.
    Text Text
  | -- | TRUE or FALSE.
    Boolean Bool
  | -- | NIL, the empty list.
    Nil
  | -- | A name that is not applied: a parameter, or a LET
    -- definition used as a value.
    Name Text
  | -- | An application of the named function — a DEF
    -- definition or a built-in — to its arguments.
    Call Text [Expr]
  | -- | A conditional expression: condition, then-branch,
    -- else-branch.
    If Expr Expr Expr
  | -- | An infix operation.
    Binary BinOp Expr Expr
  | -- | Unary minus.
    Negate Expr
  | -- | Logical negation.
    Not Expr
  deriving (Eq, Show)

-- | The infix operators (SPEC 3.5).
data BinOp
  = Add
  | Subtract
  | Multiply
  | Divide
  | Modulo
  | Equal
  | NotEqual
  | Less
  | Greater
  | LessOrEqual
  | GreaterOrEqual
  | And
  | Or
  deriving (Eq, Show)

-- | A text error (SPEC 3.7): the first error the parser
-- meets in reading order, at a 1-based line and column,
-- with a message stating what was expected or what was
-- found.
data ParseError = ParseError
  { parseErrorLine :: Int,
    parseErrorColumn :: Int,
    parseErrorMessage :: Text
  }
  deriving (Eq, Show)
