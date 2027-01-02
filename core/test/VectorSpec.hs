{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the conformance vector format and checker (SPEC
-- section 6).
module VectorSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Heap (ReadValue (..))
import Fc1500.Machine (Fault (..), SoundEvent (..))
import Fc1500.Vector
  ( CheckFailure (..),
    Expectation (..),
    Vector (..),
    VectorError (..),
    checkVector,
    faultConstructor,
    parseValueText,
    parseVector,
  )
import Test.Hspec (Spec, describe, expectationFailure, it, shouldBe)

spec :: Spec
spec = do
  describe "parsing vectors" $ do
    it "parses a halt vector with steps and cells" $ do
      parseVector arithText
        `shouldBe` Right
          Vector
            { vectorName = "arith-add",
              vectorExpect = ExpectHalt (RInt 42),
              vectorSteps = Just 4,
              vectorCells = Just 0,
              vectorStepBudget = Nothing,
              vectorCellBudget = Nothing,
              vectorClock = Nothing,
              vectorSounds = Nothing,
              vectorPicture = Nothing,
              vectorCanonical = False,
              vectorProgram = "LDC 40\nLDC 2\nADD\nSTOP\n"
            }

    it "parses a fault vector with a budget" $ do
      case parseVector stepBudgetText of
        Right vector -> do
          vectorName vector `shouldBe` "fault-step-budget"
          vectorExpect vector `shouldBe` ExpectFault "StepBudgetExhausted"
          vectorStepBudget vector `shouldBe` Just 50
          vectorSteps vector `shouldBe` Nothing
        Left err -> expectationFailure ("parse failed: " <> show err)

    it "parses a clock field and runs under it" $ do
      case parseVector clockText of
        Right vector -> do
          vectorClock vector `shouldBe` Just 45296
          checkVector vector `shouldBe` Nothing
        Left err -> expectationFailure ("parse failed: " <> show err)

    it "parses a sounds field and checks it" $ do
      case parseVector soundText of
        Right vector -> do
          vectorSounds vector `shouldBe` Just [SoundEvent 440 250]
          checkVector vector `shouldBe` Nothing
        Left err -> expectationFailure ("parse failed: " <> show err)

    it "parses a picture field and checks it" $ do
      case parseVector pictureText of
        Right vector -> do
          vectorPicture vector `shouldBe` Just [1, 0, 0, 0, 0, 0, 0]
          checkVector vector `shouldBe` Nothing
        Left err -> expectationFailure ("parse failed: " <> show err)

    it "parses the value notation" $ do
      case parseVector (haltWith "(1 2 (3 . 4) \"x\" <closure> <dummy> ())") of
        Right vector ->
          vectorExpect vector
            `shouldBe` ExpectHalt
              ( RPair
                  (RInt 1)
                  ( RPair
                      (RInt 2)
                      ( RPair
                          (RPair (RInt 3) (RInt 4))
                          ( RPair
                              (RText "x")
                              ( RPair
                                  RClosure
                                  (RPair RDummy (RPair RNil RNil))
                              )
                          )
                      )
                  )
              )
        Left err -> expectationFailure ("parse failed: " <> show err)

    it "rejects an unknown key" $ do
      parseVector "name: x\nbogus: 1\nexpect: halt 1\nsteps: 1\n\nSTOP\n"
        `shouldBe` Left (UnknownKey 2 "bogus")

    it "rejects a duplicate key" $ do
      parseVector "name: x\nname: y\nexpect: halt 1\nsteps: 1\n\nSTOP\n"
        `shouldBe` Left (DuplicateKey 2 "name")

    it "rejects a missing required field" $ do
      parseVector "expect: halt 1\nsteps: 1\n\nSTOP\n"
        `shouldBe` Left (MissingField "name")

    it "rejects steps on a fault vector" $ do
      parseVector "name: x\nexpect: fault DivisionByZero\nsteps: 3\n\nSTOP\n"
        `shouldBe` Left (StepsWithoutHalt 3)

    it "rejects cells on a fault vector" $ do
      parseVector "name: x\nexpect: fault DivisionByZero\ncells: 3\n\nSTOP\n"
        `shouldBe` Left (CellsWithoutHalt 3)

    it "rejects sounds on a fault vector" $ do
      parseVector "name: x\nexpect: fault DivisionByZero\nsounds: 440:250\n\nSTOP\n"
        `shouldBe` Left (SoundsWithoutHalt 3)

    it "rejects a picture on a fault vector" $ do
      parseVector "name: x\nexpect: fault DivisionByZero\npicture: 0 0 0 0 0 0 0\n\nSTOP\n"
        `shouldBe` Left (PictureWithoutHalt 3)

    it "rejects a clock reading past the end of the day" $ do
      parseVector "name: x\nexpect: halt 45296\nsteps: 2\nclock: 86400\n\nTIME\nSTOP\n"
        `shouldBe` Left (ClockOutOfRange 4 86400)

    it "accepts a clock reading at the end of the day" $ do
      case parseVector "name: x\nexpect: halt 86399\nsteps: 2\nclock: 86399\n\nTIME\nSTOP\n" of
        Left err -> expectationFailure ("expected a vector, got " <> show err)
        Right vector -> vectorClock vector `shouldBe` Just 86399

    it "rejects a halt vector with no steps" $ do
      parseVector "name: x\nexpect: halt 1\n\nSTOP\n"
        `shouldBe` Left (MissingField "steps")

    it "rejects an unknown fault name" $ do
      parseVector "name: x\nexpect: fault NoSuchFault\n\nSTOP\n"
        `shouldBe` Left (UnknownFault 2 "NoSuchFault")

    it "rejects a malformed value" $ do
      parseVector "name: x\nexpect: halt (1 2\nsteps: 1\n\nSTOP\n"
        `shouldBe` Left (MalformedValue 2 "(1 2")

    it "parses the canonical field and checks the program text" $ do
      case parseVector "name: x\nexpect: halt 7\nsteps: 2\ncanonical: true\n\nLDC 7\nSTOP\n" of
        Left err -> expectationFailure ("expected a vector, got " <> show err)
        Right vector -> do
          vectorCanonical vector `shouldBe` True
          checkVector vector `shouldBe` Nothing

    it "fails a canonical vector whose text is not canonical" $ do
      case parseVector "name: x\nexpect: halt 7\nsteps: 2\ncanonical: true\n\n; a comment\nLDC 7\nSTOP\n" of
        Left err -> expectationFailure ("expected a vector, got " <> show err)
        Right vector -> checkVector vector `shouldBe` Just NotCanonical

    it "rejects a canonical field with another value" $ do
      parseVector "name: x\nexpect: halt 7\nsteps: 2\ncanonical: yes\n\nLDC 7\nSTOP\n"
        `shouldBe` Left (MalformedField 4 "canonical" "yes")

    it "rejects a header with no program" $ do
      parseVector "name: x\nexpect: halt 1\nsteps: 1\n"
        `shouldBe` Left MissingProgram

  describe "checking vectors" $ do
    it "passes the arithmetic vector" $ do
      checkParsed arithText `shouldBe` Right Nothing

    it "passes the factorial vector with the derived counts" $ do
      checkParsed factorialVectorText `shouldBe` Right Nothing

    it "reports a wrong value" $ do
      checkParsed (replaceExpect arithText "halt 41")
        `shouldBe` Right (Just (WrongValue (RInt 41) (RInt 42)))

    it "reports wrong steps" $ do
      checkParsed (replaceField arithText "steps" "5")
        `shouldBe` Right (Just (WrongSteps 5 4))

    it "reports wrong cells" $ do
      checkParsed (replaceField arithText "cells" "1")
        `shouldBe` Right (Just (WrongCells 1 0))

    it "reports a halt where a fault was expected" $ do
      case checkParsed haltAsFaultText of
        Right (Just (ExpectedFaultGotHalt "DivisionByZero" (RInt 42))) -> pure ()
        other -> expectationFailure ("unexpected result: " <> show other)

    it "reports a fault where a halt was expected" $ do
      checkParsed divZeroHaltText
        `shouldBe` Right (Just (ExpectedHaltGotFault DivisionByZero))

    it "reports a wrong fault constructor" $ do
      checkParsed (replaceExpect divZeroFaultText "fault CarOfNonPair")
        `shouldBe` Right (Just (WrongFaultName "CarOfNonPair" DivisionByZero))

    it "passes a fault vector" $ do
      checkParsed divZeroFaultText `shouldBe` Right Nothing

  describe "parseValueText" $ do
    it "parses the notation of SPEC 6.2" $ do
      parseValueText "120" `shouldBe` Just (RInt 120)
      parseValueText "-3" `shouldBe` Just (RInt (-3))
      parseValueText "true" `shouldBe` Just (RBool True)
      parseValueText "nil" `shouldBe` Just RNil
      parseValueText "(1 2)"
        `shouldBe` Just (RPair (RInt 1) (RPair (RInt 2) RNil))
      parseValueText "(1 . 2)" `shouldBe` Just (RPair (RInt 1) (RInt 2))
      parseValueText "\"a\\n\"" `shouldBe` Just (RText "a\n")
    it "rejects what is not a value" $ do
      parseValueText "" `shouldBe` Nothing
      parseValueText "(1 2" `shouldBe` Nothing
      parseValueText "abc" `shouldBe` Nothing
      parseValueText "1 2" `shouldBe` Nothing

  describe "faultConstructor" $ do
    it "names every constructor" $ do
      map
        faultConstructor
        [ DivisionByZero,
          CellBudgetExhausted,
          StepBudgetExhausted,
          RapWithoutDummy,
          JoinWithoutControlFrame,
          ReturnInsideBranch,
          MissingJoin,
          HaltWithEmptyStack
        ]
        `shouldBe` [ "DivisionByZero",
                     "CellBudgetExhausted",
                     "StepBudgetExhausted",
                     "RapWithoutDummy",
                     "JoinWithoutControlFrame",
                     "ReturnInsideBranch",
                     "MissingJoin",
                     "HaltWithEmptyStack"
                   ]

-- Helpers.

-- | Parse a vector text and check it; the parse error, if
-- any, is returned on the left. Every fixture used with this
-- helper parses, so expectations are stated on the right.
checkParsed :: Text -> Either VectorError (Maybe CheckFailure)
checkParsed text = checkVector <$> parseVector text

-- | A vector text with the given expectation.
haltWith :: Text -> Text
haltWith value =
  "name: notation\nexpect: halt "
    <> value
    <> "\nsteps: 1\n\nSTOP\n"

-- | Replace the expect field of a vector text.
replaceExpect :: Text -> Text -> Text
replaceExpect text newExpect =
  Text.unlines
    [ if "expect:" `Text.isPrefixOf` line
        then "expect: " <> newExpect
        else line
      | line <- Text.lines text
    ]

-- | Replace one field's value in a vector text.
replaceField :: Text -> Text -> Text -> Text
replaceField text key value =
  Text.unlines
    [ if (key <> ":") `Text.isPrefixOf` line
        then key <> ": " <> value
        else line
      | line <- Text.lines text
    ]

arithText :: Text
arithText =
  Text.unlines
    [ "; The arithmetic example of SPEC 2.7.",
      "name: arith-add",
      "expect: halt 42",
      "steps: 4",
      "cells: 0",
      "",
      "LDC 40",
      "LDC 2",
      "ADD",
      "STOP"
    ]

stepBudgetText :: Text
stepBudgetText =
  Text.unlines
    [ "name: fault-step-budget",
      "expect: fault StepBudgetExhausted",
      "step-budget: 50",
      "",
      "DUM",
      "LDC 0",
      "LDF loop",
      "RAP",
      "STOP",
      "",
      "loop:",
      "  LD 0",
      "  LD 1",
      "  AP",
      "  RTN"
    ]

clockText :: Text
clockText =
  Text.unlines
    [ "name: clock-time",
      "expect: halt 45296",
      "steps: 2",
      "cells: 0",
      "clock: 45296",
      "",
      "TIME",
      "STOP"
    ]

soundText :: Text
soundText =
  Text.unlines
    [ "name: sound-beep",
      "expect: halt nil",
      "steps: 5",
      "cells: 0",
      "sounds: 440:250",
      "",
      "LDC 440",
      "LDC 250",
      "BEEP",
      "LDC nil",
      "STOP"
    ]

pictureText :: Text
pictureText =
  Text.unlines
    [ "name: picture-dot",
      "expect: halt (1 0 0 0 0 0 0)",
      "steps: 17",
      "cells: 7",
      "picture: 1 0 0 0 0 0 0",
      "",
      "LDC nil",
      "LDC 0",
      "CONS",
      "LDC 0",
      "CONS",
      "LDC 0",
      "CONS",
      "LDC 0",
      "CONS",
      "LDC 0",
      "CONS",
      "LDC 0",
      "CONS",
      "LDC 1",
      "CONS",
      "SHOW",
      "STOP"
    ]

divZeroFaultText :: Text
divZeroFaultText =
  Text.unlines
    [ "name: fault-div-zero",
      "expect: fault DivisionByZero",
      "",
      "LDC 1",
      "LDC 0",
      "DIV",
      "STOP"
    ]

haltAsFaultText :: Text
haltAsFaultText =
  Text.unlines
    [ "name: halt-as-fault",
      "expect: fault DivisionByZero",
      "",
      "LDC 40",
      "LDC 2",
      "ADD",
      "STOP"
    ]

divZeroHaltText :: Text
divZeroHaltText =
  Text.unlines
    [ "name: div-zero-as-halt",
      "expect: halt 0",
      "steps: 4",
      "",
      "LDC 1",
      "LDC 0",
      "DIV",
      "STOP"
    ]

-- | The factorial program of SPEC 2.7 as a vector. The step
-- and cell counts are derived by hand from SPEC 1: the body
-- costs 13 steps per recursive level plus 7 at the base (so
-- 4 main steps + 5 x 13 + 7 + the final STOP = 77), and the
-- run allocates one dummy cell, one closure cell, one RAP
-- environment cell and five AP environment cells (8).
factorialVectorText :: Text
factorialVectorText =
  Text.unlines
    [ "name: factorial",
      "expect: halt 120",
      "steps: 77",
      "cells: 8",
      "",
      "DUM",
      "LDC 5",
      "LDF fact",
      "RAP",
      "STOP",
      "",
      "fact:",
      "  LD 0",
      "  LDC 0",
      "  EQ",
      "  SEL done recurse",
      "  RTN",
      "",
      "done:",
      "  LDC 1",
      "  JOIN",
      "",
      "recurse:",
      "  LD 0",
      "  LD 0",
      "  LDC 1",
      "  SUB",
      "  LD 1",
      "  AP",
      "  MUL",
      "  JOIN"
    ]
