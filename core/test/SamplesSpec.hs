{-# LANGUAGE OverloadedStrings #-}

-- | The bundled sample programs: every sample file in the
-- package's @samples/@ directory named below is entered
-- into a dictionary over the standard prelude, as in a
-- session, and its expression is compiled and run on the
-- machine; the result must be the value SPEC 3.9 states.
-- Together the samples are the 0.3.0 gate of parent #3.
module SamplesSpec (spec) where

import Data.Text (Text)
import qualified Data.Text.IO as TextIO
import Fc1500.Compile (Dictionary, compileExpression, enterDefinition)
import Fc1500.Heap (ReadValue (..), readBack)
import Fc1500.Machine (Outcome (..), defaultConfig, runMachine)
import Fc1500.Parse (parseExpression, parseProgram)
import Fc1500.Prelude (preludeDictionary)
import System.FilePath ((</>))
import Test.Hspec
  ( Spec,
    describe,
    expectationFailure,
    it,
    shouldBe,
  )

-- | One sample: its file under @samples/@, the expression
-- to run with its definitions in scope, and the value the
-- specification states for it.
data Sample = Sample
  { sampleFile :: FilePath,
    sampleExpression :: Text,
    sampleExpected :: ReadValue
  }

samples :: [Sample]
samples =
  [ Sample "factorial.fundamental" "FACT(5)" (RInt 120),
    Sample "gcd.fundamental" "GCD(48, 36)" (RInt 12),
    Sample "fibonacci.fundamental" "FIB(10)" (RInt 55),
    Sample "loan.fundamental" "BALANCE(10000, 1, 1000, 3)" (RInt 7272),
    Sample "average.fundamental" "AVERAGE(CONS(10, CONS(20, CONS(30, NIL))))" (RInt 20)
  ]

spec :: Spec
spec = describe "sample programs" $ mapM_ checkSample samples

checkSample :: Sample -> Spec
checkSample sample =
  it (sampleFile sample) $ do
    text <- TextIO.readFile ("samples" </> sampleFile sample)
    case parseProgram text of
      Left err -> expectationFailure ("parse failed: " <> show err)
      Right definitions -> case enterAll preludeDictionary definitions of
        Left err -> expectationFailure ("entry failed: " <> show err)
        Right dict -> runSample dict sample
  where
    enterAll dict [] = Right dict
    enterAll dict (definition : rest) = case enterDefinition dict definition of
      Left err -> Left err
      Right dict' -> enterAll dict' rest

runSample :: Dictionary -> Sample -> IO ()
runSample dict sample = case parseExpression (sampleExpression sample) of
  Left err -> expectationFailure ("expression parse failed: " <> show err)
  Right expr -> case compileExpression dict expr of
    Left err -> expectationFailure ("compile failed: " <> show err)
    Right code -> case runMachine defaultConfig code of
      Faulted fault -> expectationFailure ("machine fault: " <> show fault)
      Halted value _ _ heap _ _ ->
        readBack heap value `shouldBe` sampleExpected sample
