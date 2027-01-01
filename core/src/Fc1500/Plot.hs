{-# LANGUAGE OverloadedStrings #-}

-- | The plotter's printed forms (SPEC 5.9): the tree of an
-- expression and the reduction trace of a run, rendered by
-- the core as lines of text for the shell to put on paper.
-- Both are total: what cannot be printed as a tree or a
-- trace is the error line itself, which is what the plotter
-- prints in its place.
module Fc1500.Plot
  ( expressionTree,
    traceExpression,
    traceStepCap,
  )
where

import Data.Bifunctor (first)
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Compile (compileExpression)
import Fc1500.Display (displayCompileError, displayParseError)
import Fc1500.Inspect (Snapshot (..), SnapshotStatus (..), inspectSteps)
import Fc1500.Lang (Expr)
import qualified Fc1500.Lang as Lang
import Fc1500.Machine (Config)
import Fc1500.Parse (parseExpression)
import Fc1500.Session (buildDictionary)
import Fc1500.Value (Code)

-- | Print the tree of an expression (SPEC 5.9): one line per
-- node, indented two spaces per level. An expression that
-- does not read prints its text error line instead.
expressionTree :: Text -> Text
expressionTree source =
  case parseExpression source of
    Left err -> displayParseError err
    Right expr -> Text.intercalate "\n" (treeLines expr)

-- | A node's line label and its children, in order (SPEC
-- 5.9).
nodeParts :: Expr -> (Text, [Expr])
nodeParts expr = case expr of
  Lang.Integer n -> (Text.pack (show n), [])
  Lang.Text t -> (quotedText t, [])
  Lang.Boolean b -> (if b then "TRUE" else "FALSE", [])
  Lang.Nil -> ("NIL", [])
  Lang.Name name -> (name, [])
  Lang.Call name args -> (name, args)
  Lang.If condition thenBranch elseBranch -> ("IF", [condition, thenBranch, elseBranch])
  Lang.Binary op left right -> (binOpLabel op, [left, right])
  Lang.Negate operand -> ("-", [operand])
  Lang.Not operand -> ("NOT", [operand])

-- | The canonical form of an infix operator (SPEC 3.5).
binOpLabel :: Lang.BinOp -> Text
binOpLabel op = case op of
  Lang.Add -> "+"
  Lang.Subtract -> "-"
  Lang.Multiply -> "*"
  Lang.Divide -> "/"
  Lang.Modulo -> "MOD"
  Lang.Equal -> "="
  Lang.NotEqual -> "<>"
  Lang.Less -> "<"
  Lang.Greater -> ">"
  Lang.LessOrEqual -> "<="
  Lang.GreaterOrEqual -> ">="
  Lang.And -> "AND"
  Lang.Or -> "OR"

-- | A text literal in the notation of SPEC 2.1: quoted, with
-- the four escapes.
quotedText :: Text -> Text
quotedText t = "\"" <> Text.concatMap escape t <> "\""
  where
    escape c = case c of
      '"' -> "\\\""
      '\\' -> "\\\\"
      '\n' -> "\\n"
      '\t' -> "\\t"
      _ -> Text.singleton c

treeLines :: Expr -> [Text]
treeLines = go 0
  where
    go depth node =
      let (label, children) = nodeParts node
          indent = Text.replicate (depth * 2) " "
       in (indent <> label) : concatMap (go (depth + 1)) children

-- | The step cap of a printed trace (SPEC 5.9).
traceStepCap :: Int
traceStepCap = 200

-- | Print the reduction trace of an expression (SPEC 5.9),
-- evaluated against the given definitions under the given
-- configuration: one line per step from step 0, then the
-- HALT line, the fault's line, or the truncation line. An
-- expression that does not read, or whose definitions do
-- not compile, prints the error line instead.
traceExpression :: Config -> Text -> Text -> Text
traceExpression config definitionsSource expressionSource =
  case traced of
    Left line -> line
    Right lines' -> Text.intercalate "\n" lines'
  where
    traced = do
      dictionary <- buildDictionary definitionsSource
      expression <- first displayParseError (parseExpression expressionSource)
      code <- first displayCompileError (compileExpression dictionary expression)
      pure (traceLines config code)

-- | The trace lines of a compiled program, walked through
-- the inspector's own replay (SPEC 5.7), so the states are
-- the states the runner passes through.
traceLines :: Config -> Code -> [Text]
traceLines config code = go 0
  where
    go count =
      let snap = inspectSteps config code count
          line = stepLine snap
       in case snapshotStatus snap of
            SnapshotRunning
              | count >= traceStepCap ->
                  [line, "... TRUNCATED AT " <> Text.pack (show traceStepCap) <> " STEPS"]
              | otherwise -> line : go (count + 1)
            SnapshotHalted value -> [line, "HALT " <> value]
            SnapshotFaulted _ faultLine -> [line, faultLine]

-- | One trace line (SPEC 5.9): the step count, the head
-- instruction of the control list by its mnemonic - LDC
-- keeps its value - and the top of the stack, or - when the
-- stack is empty.
stepLine :: Snapshot -> Text
stepLine snap =
  Text.pack (show (snapshotSteps snap))
    <> " "
    <> controlHead (snapshotControl snap)
    <> " S: "
    <> stackTop (snapshotStack snap)
  where
    controlHead control = case control of
      [] -> "(END)"
      (headLine : _) ->
        let mnemonic = Text.takeWhile (/= ' ') headLine
         in if mnemonic == "LDC" then headLine else mnemonic
    stackTop stack = case stack of
      [] -> "-"
      (top : _) -> top
