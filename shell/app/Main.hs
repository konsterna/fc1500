{-# LANGUAGE JavaScriptFFI #-}
{-# LANGUAGE OverloadedStrings #-}

-- | The device shell's Haskell half: the fc1500-core library,
-- compiled with GHC's JavaScript backend, exposed to the web
-- shell as thirteen synchronous functions on @globalThis.fc1500@:
--
-- * @evaluate(definitions, expression, budget)@ - RUN mode
--   (SPEC 5.4); a success that recorded sound carries a
--   SOUNDS line after the display line (ADR 0019).
-- * @checkDefinition(definition)@ - DEF mode (SPEC 5.5)
-- * @checkName(definitions, name)@ - RESERVE mode (SPEC 5.6)
-- * @inspect(source, steps, budget)@ - the inspector (SPEC
--   5.7, ADR 0013): assemble the program and replay it from
--   its initial state by at most the given number of steps;
--   the text of a success is the snapshot in its line form.
-- * @inspectValue(source, query, budget)@ - the inspector's
--   value tree (SPEC 5.7): the query is a step count and a
--   value address in one text ("14 S 0 tail"), because the
--   callback interface takes at most three arguments (ADR
--   0012, the value-tree amendment); the text of a success
--   is the tree in its line form, and of a failure the error
--   line for a place that does not resolve.
-- * @disassemble(source)@ - the inspector's listing (SPEC
--   5.7): the program in the canonical disassembly of SPEC
--   2.5, or the assembly error line.
-- * @stepOver(source, steps, budget)@ and
--   @stepOut(source, steps, budget)@ - the inspector's
--   call-wise steps (SPEC 5.7): replay to the given step
--   count, move by one call, and answer with the snapshot
--   there, in the line form of @inspect@.
-- * @consoleRun(definitions, expression, budget)@ - the
--   console's evaluation (SPEC 5.7): like @evaluate@, but a
--   success answers with the run in its compound line form
--   (the halted snapshot's text, a PROGRAM line, and the
--   compiled program's disassembly), so the result value
--   can be expanded by replay through @inspectValue@;
--   a failure answers with the device's error line.
-- * @runWatch(source, query, budget)@ - a run under a watch
--   (SPEC 5.7): the query packs the step count and the
--   watch text ("<steps> <watch>"), as @inspectValue@'s
--   query packs its count and address; the answer is the
--   snapshot where the watch stops the run, in the line
--   form of @inspect@, or the watch's refusal line.
-- * @checkProgram(source)@ - a program file load (SPEC 4.3):
--   the text of a success is the count of definitions the
--   file holds.
-- * @plotTree(expression)@ - the plotter's tree print (SPEC
--   5.9): the tree's lines, or the error line the plotter
--   prints instead; always a success, since the paper takes
--   either.
-- * @plotTrace(definitions, expression, budget)@ - the
--   plotter's trace print (SPEC 5.9): the trace's lines, or
--   the error line; always a success, for the same reason.
--
-- The last argument of the budgeted operations is the
-- run's configuration text (ADR 0018): the cell budget the
-- shell's expansion module state selects (SPEC 5.8), a
-- space, and the run's clock reading in seconds since
-- midnight (SPEC 1.4). A bare budget text means the
-- default reading. The expanded budget answers with the
-- expanded configuration, anything else with the default.
--
-- Each returns @{ ok: true, text }@ with the display text of
-- the result (for checkDefinition, the definition's name; for
-- checkName, the empty text), or @{ ok: false, text }@ with
-- the display text of the error - the exact lines of SPEC 5,
-- produced by "Fc1500.Session", "Fc1500.Inspect" and
-- "Fc1500.Display", so the web shell renders them and decides
-- nothing.
--
-- The program also writes the core's health line into the
-- page's @#core-status@ element, as the toolchain spike in
-- @spike/@ first did: the value in it is computed here, so a
-- correct page proves the compiled core actually ran.
module Main (main) where

import Data.Text (Text)
import qualified Data.Text as Text
import qualified Data.Text.Read as TextRead
import Fc1500 (machineName)
import Fc1500.Inspect
  ( consoleRunText,
    disassembleSource,
    evaluateForConsole,
    inspectSource,
    snapshotText,
    stepOutSource,
    stepOverSource,
    valueTreeText,
    watchRunQuery,
  )
import Fc1500.Machine (Config (..), SoundEvent (..), defaultConfig, expandedCellBudget, expandedConfig)
import Fc1500.Plot (expressionTree, traceExpression)
import Fc1500.Session (RunResult (..), checkDefinition, checkName, checkProgram, evaluateRun)
import GHC.JS.Foreign.Callback (Callback, syncCallback1', syncCallback2', syncCallback3')
import GHC.JS.Prim (JSVal, fromJSString, toJSString)
import Unsafe.Coerce (unsafeCoerce)

-- | Set the text of the page's @#core-status@ element. In GHC's
-- JavaScript backend the import string is an expression denoting
-- a function, which the generated code applies to the arguments;
-- it is not a template with @$1@ placeholders (that was the old
-- GHCJS convention).
foreign import javascript unsafe "((x) => { document.getElementById('core-status').textContent = x; })"
  setCoreStatus :: JSVal -> IO ()

-- | A successful bridge result: @{ ok: true, text }@.
foreign import javascript unsafe "((text) => ({ ok: true, text: text }))"
  okResult :: JSVal -> IO JSVal

-- | A failed bridge result: @{ ok: false, text }@.
foreign import javascript unsafe "((text) => ({ ok: false, text: text }))"
  errorResult :: JSVal -> IO JSVal

-- | Publish the thirteen operations as @globalThis.fc1500@.
foreign import javascript unsafe "((evaluate, checkDefinition, checkName, inspect, inspectValue, disassemble, stepOver, stepOut, consoleRun, runWatch, checkProgram, plotTree, plotTrace) => { globalThis.fc1500 = { evaluate: evaluate, checkDefinition: checkDefinition, checkName: checkName, inspect: inspect, inspectValue: inspectValue, disassemble: disassemble, stepOver: stepOver, stepOut: stepOut, consoleRun: consoleRun, runWatch: runWatch, checkProgram: checkProgram, plotTree: plotTree, plotTrace: plotTrace }; })"
  registerCore :: JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> JSVal -> IO ()

-- | A text argument from the shell.
fromText :: JSVal -> Text
fromText value = Text.pack (fromJSString value)

-- | A text result to the shell.
toText :: Text -> JSVal
toText text = toJSString (Text.unpack text)

-- | Answer a bridge call that returns display text either way.
respond :: Either Text Text -> IO JSVal
respond (Right text) = okResult (toText text)
respond (Left err) = errorResult (toText err)

-- | Answer a bridge call that returns only success or an error.
respondUnit :: Either Text () -> IO JSVal
respondUnit (Right ()) = okResult (toText "")
respondUnit (Left err) = errorResult (toText err)

-- | A step count from the shell: a decimal text, read
-- structurally; anything else is zero, and the count is
-- bounded so a stray request cannot replay forever.
parseSteps :: Text -> Int
parseSteps text =
  case TextRead.decimal text of
    Right (count, rest) | Text.null rest -> min count 1000000
    _ -> 0

-- | A value-tree query from the shell: a step count and a
-- value address in one text (ADR 0012, the value-tree
-- amendment). The count is a decimal, then one space, then
-- the address, which may itself contain spaces; anything
-- else is not a query. The count is bounded as in
-- 'parseSteps'.
parseQuery :: Text -> Maybe (Int, Text)
parseQuery text =
  case TextRead.decimal text of
    Right (count, rest) ->
      case Text.stripPrefix " " rest of
        Just address
          | not (Text.null address) -> Just (min count 1000000, address)
        _ -> Nothing
    Left _ -> Nothing

-- | The configuration a budget argument selects (SPEC 5.8):
-- the expanded cell budget answers with the expansion
-- module's configuration; anything else is the default
-- machine.
budgetConfig :: Text -> Config
budgetConfig text =
  case TextRead.decimal text of
    Right (count, rest)
      | Text.null rest && count == expandedCellBudget -> expandedConfig
    _ -> defaultConfig

-- | The configuration a run argument selects (ADR 0018):
-- the budget configuration above, with the run's clock
-- reading (SPEC 1.4) the text may carry after the budget,
-- separated by one space. A bare budget text, or a reading
-- that does not parse, means the default reading.
runConfig :: Text -> Config
runConfig text = base {configClock = clock}
  where
    (budgetText, rest) = Text.break (== ' ') text
    base = budgetConfig budgetText
    clock =
      case Text.stripPrefix " " rest of
        Just digits ->
          case TextRead.decimal digits of
            Right (count, leftover) | Text.null leftover -> count
            _ -> 0
        Nothing -> 0

-- | An evaluation's bridge text (ADRs 0019 and 0020): the
-- display line, with the run's sound events appended as a
-- SOUNDS line of pitch:length pairs when the run recorded
-- any, and its shown picture as a PICTURE line of the
-- seven row masks when it was shown one. The shell splits
-- the lines off and performs them; the display line itself
-- is unchanged.
evaluationText :: RunResult -> Text
evaluationText result =
  runDisplay result <> soundsSuffix <> pictureSuffix
  where
    soundsSuffix =
      case runSounds result of
        [] -> ""
        sounds -> "\nSOUNDS " <> Text.intercalate " " (map soundText sounds)
    soundText event =
      Text.pack (show (soundPitch event))
        <> ":"
        <> Text.pack (show (soundLength event))
    pictureSuffix =
      case runPicture result of
        Nothing -> ""
        Just rows ->
          "\nPICTURE " <> Text.intercalate " " (map (Text.pack . show) rows)

-- | A value only Haskell computes here: the browser displays it,
-- so a correct page proves the compiled core actually ran.
factorial :: Int -> Int
factorial n = product [1 .. n]

-- | A callback as the JavaScript value it wraps. 'Callback'
-- is a newtype over 'JSVal' whose constructor the public
-- module does not export, so the representation identity is
-- stated with a coercion; for a newtype that coercion is
-- free and exact.
callbackValue :: Callback a -> JSVal
callbackValue = unsafeCoerce

main :: IO ()
main = do
  evaluate <-
    syncCallback3' $ \definitions expression budget ->
      respond
        ( fmap
            evaluationText
            ( evaluateRun
                (runConfig (fromText budget))
                (fromText definitions)
                (fromText expression)
            )
        )
  checkDef <-
    syncCallback1' $ \definition ->
      respond (checkDefinition (fromText definition))
  checkNm <-
    syncCallback2' $ \definitions name ->
      respondUnit (checkName (fromText definitions) (fromText name))
  inspect <-
    syncCallback3' $ \source steps budget ->
      respond
        ( fmap
            snapshotText
            ( inspectSource
                (runConfig (fromText budget))
                (fromText source)
                (parseSteps (fromText steps))
            )
        )
  inspectVal <-
    syncCallback3' $ \source query budget ->
      respond
        ( case parseQuery (fromText query) of
            Nothing -> Left "ERROR: NO SUCH VALUE"
            Just (count, address) ->
              valueTreeText
                (runConfig (fromText budget))
                (fromText source)
                count
                address
        )
  disasm <-
    syncCallback1' $ \source ->
      respond (disassembleSource (fromText source))
  stepOver <-
    syncCallback3' $ \source steps budget ->
      respond
        ( fmap
            snapshotText
            ( stepOverSource
                (runConfig (fromText budget))
                (fromText source)
                (parseSteps (fromText steps))
            )
        )
  stepOut <-
    syncCallback3' $ \source steps budget ->
      respond
        ( fmap
            snapshotText
            ( stepOutSource
                (runConfig (fromText budget))
                (fromText source)
                (parseSteps (fromText steps))
            )
        )
  consoleRun <-
    syncCallback3' $ \definitions expression budget ->
      respond
        ( fmap
            consoleRunText
            ( evaluateForConsole
                (runConfig (fromText budget))
                (fromText definitions)
                (fromText expression)
            )
        )
  runWatchCb <-
    syncCallback3' $ \source query budget ->
      respond
        ( fmap
            snapshotText
            ( watchRunQuery
                (runConfig (fromText budget))
                (fromText source)
                (fromText query)
            )
        )
  checkProg <-
    syncCallback1' $ \source ->
      respond (fmap (Text.pack . show) (checkProgram (fromText source)))
  plotTree <-
    syncCallback1' $ \expression ->
      respond (Right (expressionTree (fromText expression)))
  plotTrace <-
    syncCallback3' $ \definitions expression budget ->
      respond
        ( Right
            ( traceExpression
                (runConfig (fromText budget))
                (fromText definitions)
                (fromText expression)
            )
        )
  registerCore
    (callbackValue evaluate)
    (callbackValue checkDef)
    (callbackValue checkNm)
    (callbackValue inspect)
    (callbackValue inspectVal)
    (callbackValue disasm)
    (callbackValue stepOver)
    (callbackValue stepOut)
    (callbackValue consoleRun)
    (callbackValue runWatchCb)
    (callbackValue checkProg)
    (callbackValue plotTree)
    (callbackValue plotTrace)
  let message =
        Text.unpack machineName
          <> " core online: 10! = "
          <> show (factorial 10)
  setCoreStatus (toJSString message)
