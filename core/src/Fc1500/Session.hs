{-# LANGUAGE OverloadedStrings #-}

-- | The device operations of SPEC 5.4 to 5.6 over source
-- text. The shell holds the entered definitions as source
-- (the program file format of section 4 is the source
-- itself) and calls these operations: entering one
-- definition in DEF, checking a name for RESERVE, and
-- evaluating an expression in RUN. Every result is already
-- in display form (Fc1500.Display): the value or the error
-- line, exactly as the LCD shows it.
module Fc1500.Session
  ( RunResult (..),
    buildDictionary,
    checkDefinition,
    checkName,
    checkProgram,
    evaluateExpression,
    evaluateRun,
  )
where

import Control.Monad (foldM)
import Data.Bifunctor (first)
import Data.Text (Text)
import Fc1500.Compile
  ( CompileError (..),
    Dictionary,
    compileExpression,
    enterDefinition,
  )
import Fc1500.Display
  ( displayCompileError,
    displayFault,
    displayParseError,
    displayValue,
  )
import Fc1500.Lang (Definition (..))
import Fc1500.Machine (Config, Outcome (..), SoundEvent, runMachine)
import Fc1500.Parse (parseExpression, parseProgram)
import Fc1500.Prelude (preludeDictionary)

-- | The dictionary of the standard prelude with the entered
-- definitions folded over it, in entry order, so a later
-- definition replaces an earlier one of the same name (3.6).
buildDictionary :: Text -> Either Text Dictionary
buildDictionary source = do
  definitions <- first displayParseError (parseProgram source)
  first displayCompileError (foldM enterDefinition preludeDictionary definitions)

-- | The name a definition binds.
definitionName :: Definition -> Text
definitionName definition =
  case definition of
    ValueDef name _ -> name
    FunctionDef name _ _ -> name

-- | Check one definition line for DEF mode (5.5): the line
-- must be exactly one definition, free of text errors and
-- entry errors (3.7). Dictionary errors are not checked -
-- they are reported only for definitions an evaluation
-- reaches (3.7), so a definition may mention names that do
-- not exist yet. On success, the definition's name.
checkDefinition :: Text -> Either Text Text
checkDefinition source = do
  definitions <- first displayParseError (parseProgram source)
  case definitions of
    [] -> Left "ERROR: NO DEFINITION"
    [definition] -> do
      _ <- first displayCompileError (enterDefinition preludeDictionary definition)
      pure (definitionName definition)
    _ -> Left "ERROR: ONE DEFINITION AT A TIME"

-- | Check a whole program file for a load (4.3): the text
-- must parse, and every definition in it must enter over the
-- prelude, or the file is rejected whole with the first
-- error, in display form. Dictionary errors are not checked
-- - they are reported only for definitions an evaluation
-- reaches (3.7). On success, the number of definitions the
-- file holds; an empty or comments-only file holds none and
-- is valid.
checkProgram :: Text -> Either Text Int
checkProgram source = do
  definitions <- first displayParseError (parseProgram source)
  _ <- first displayCompileError (foldM enterDefinition preludeDictionary definitions)
  pure (length definitions)

-- | What a RUN evaluation reports (SPEC 1.4): the value in
-- display form, the sound events the run recorded, in
-- order, and the row masks of the picture the run was
-- shown, if any.
data RunResult = RunResult
  { runDisplay :: Text,
    runSounds :: [SoundEvent],
    runPicture :: Maybe [Integer]
  }
  deriving (Eq, Show)

-- | Evaluate one expression for RUN mode (5.4) against the
-- entered definitions, under the given configuration - the
-- default, or the heap expansion module's (5.8): the value
-- in display form, or the error line - a text error, a
-- dictionary error (3.7), or a machine fault (1.4).
evaluateExpression :: Config -> Text -> Text -> Either Text Text
evaluateExpression config definitionsSource expressionSource =
  runDisplay <$> evaluateRun config definitionsSource expressionSource

-- | 'evaluateExpression' with the run's whole outcome
-- (1.4): the display form of the value, its sound log and
-- its shown picture. A faulted run reports the fault
-- alone, as the outcome does (1.4).
evaluateRun :: Config -> Text -> Text -> Either Text RunResult
evaluateRun config definitionsSource expressionSource = do
  dictionary <- buildDictionary definitionsSource
  expression <- first displayParseError (parseExpression expressionSource)
  code <- first displayCompileError (compileExpression dictionary expression)
  case runMachine config code of
    Halted value _ _ heap sounds picture ->
      pure (RunResult (displayValue heap value) sounds picture)
    Faulted fault -> Left (displayFault fault)

-- | Check a name for RESERVE (5.6): the name must be defined
-- in the current dictionary, as a function or as a value.
-- Compiling the name as an expression settles it - a
-- function name reports FunctionUsedAsValue, which for this
-- check is success, and an undefined name reports itself.
checkName :: Text -> Text -> Either Text ()
checkName definitionsSource name = do
  dictionary <- buildDictionary definitionsSource
  expression <- first displayParseError (parseExpression name)
  case compileExpression dictionary expression of
    Right _ -> pure ()
    Left (FunctionUsedAsValue _) -> pure ()
    Left err -> Left (displayCompileError err)
