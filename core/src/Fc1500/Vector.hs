{-# LANGUAGE OverloadedStrings #-}

-- | Conformance vectors (SPEC section 6): the vector file
-- format, its parser, and the checker that assembles a
-- vector's program, runs it under the vector's budgets and
-- compares the outcome with the vector's expectation.
module Fc1500.Vector
  ( Vector (..),
    Expectation (..),
    VectorError (..),
    CheckFailure (..),
    parseVector,
    parseValueText,
    checkVector,
    faultConstructor,
  )
where

import Data.Char (chr, digitToInt, isDigit, isHexDigit)
import Data.Maybe (fromMaybe)
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Asm (AsmError, assemble, disassemble)
import Fc1500.Heap (ReadValue (..), readBack)
import Fc1500.Machine
  ( Config (..),
    Fault (..),
    Outcome (..),
    SoundEvent (..),
    defaultConfig,
    runMachine,
  )
import Fc1500.Value (Code)

-- | A parsed conformance vector.
data Vector = Vector
  { vectorName :: Text,
    vectorExpect :: Expectation,
    -- | The exact step count a halt must report; always
    -- present for a halt expectation, never for a fault.
    vectorSteps :: Maybe Int,
    vectorCells :: Maybe Int,
    vectorStepBudget :: Maybe Int,
    vectorCellBudget :: Maybe Int,
    -- | The run's clock reading (SPEC 1.4); absent means
    -- the default reading of zero.
    vectorClock :: Maybe Int,
    -- | The sound events the run must record, in order
    -- (SPEC 1.4); absent means they are not compared.
    vectorSounds :: Maybe [SoundEvent],
    -- | The row masks of the picture the run must be
    -- shown (SPEC 1.4); absent means it is not compared.
    vectorPicture :: Maybe [Integer],
    -- | Whether the program text must be the canonical
    -- disassembly of the program (SPEC 6.1, 2.5).
    vectorCanonical :: Bool,
    -- | The program text, verbatim.
    vectorProgram :: Text
  }
  deriving (Eq, Show)

-- | What a vector requires of its run.
data Expectation
  = -- | The run halts with this value (read back from the
    -- heap, SPEC 6.2).
    ExpectHalt ReadValue
  | -- | The run faults with the fault constructor of this
    -- name; payloads are not part of an expectation (SPEC
    -- 6.2).
    ExpectFault Text
  deriving (Eq, Show)

-- | A vector file error (SPEC 6.1): the file is not a vector
-- at all, as opposed to a vector whose program disagrees.
data VectorError
  = -- | A header line that is not of the form @key: value@.
    BadFieldLine Int Text
  | -- | A key the format does not define.
    UnknownKey Int Text
  | -- | A key given twice.
    DuplicateKey Int Text
  | -- | A required field is absent.
    MissingField Text
  | -- | A field whose value is malformed in a way no more
    -- specific constructor covers: the line, the key and the
    -- value.
    MalformedField Int Text Text
  | -- | An expectation that is neither a halt nor a fault
    -- form.
    MalformedExpect Int Text
  | -- | A fault expectation naming no fault constructor.
    UnknownFault Int Text
  | -- | A halt expectation whose value notation does not
    -- parse.
    MalformedValue Int Text
  | -- | An integer field whose value is not a non-negative
    -- integer: the line, the key and the value.
    MalformedInteger Int Text Text
  | -- | A budget field whose value is zero.
    NonPositiveBudget Int Text
  | -- | A steps field on a fault vector (SPEC 6.1).
    StepsWithoutHalt Int
  | -- | A cells field on a fault vector (SPEC 6.1).
    CellsWithoutHalt Int
  | -- | A sounds field on a fault vector (SPEC 6.1).
    SoundsWithoutHalt Int
  | -- | A picture field on a fault vector (SPEC 6.1).
    PictureWithoutHalt Int
  | -- | A clock field outside the reading's range, 0 to
    -- 86399 (SPEC 6.1, 1.4): the line and the value.
    ClockOutOfRange Int Int
  | -- | The header is not followed by a program.
    MissingProgram
  deriving (Eq, Show)

-- | The way a run disagrees with its vector.
data CheckFailure
  = -- | The program does not assemble.
    AssemblyFailed AsmError
  | -- | A halt was expected; the run faulted with this fault.
    ExpectedHaltGotFault Fault
  | -- | A fault was expected; the run halted with this value.
    ExpectedFaultGotHalt Text ReadValue
  | -- | The run faulted with a different constructor than
    -- expected: the expected name and the actual fault.
    WrongFaultName Text Fault
  | -- | The halted value differs: the expected and the
    -- actual value.
    WrongValue ReadValue ReadValue
  | -- | The step count differs: expected, then actual.
    WrongSteps Int Int
  | -- | The cell count differs: expected, then actual.
    WrongCells Int Int
  | -- | The sound log differs: the expected events, then
    -- the recorded ones.
    WrongSounds [SoundEvent] [SoundEvent]
  | -- | The shown picture differs: the expected row
    -- masks, then the run's; the run's side is absent when
    -- the run was shown no picture.
    WrongPicture (Maybe [Integer]) (Maybe [Integer])
  | -- | The vector is marked canonical, and its program text
    -- is not the canonical disassembly of its program (SPEC
    -- 6.1, 2.5).
    NotCanonical
  deriving (Eq, Show)

-- | The name of a fault's constructor.
faultConstructor :: Fault -> Text
faultConstructor fault =
  case fault of
    StackUnderflow _ -> "StackUnderflow"
    AppliedNonClosure _ -> "AppliedNonClosure"
    CarOfNonPair _ -> "CarOfNonPair"
    CdrOfNonPair _ -> "CdrOfNonPair"
    NotAnInteger _ _ -> "NotAnInteger"
    NotABoolean _ -> "NotABoolean"
    NotAPicture _ -> "NotAPicture"
    DivisionByZero -> "DivisionByZero"
    EnvironmentIndexOutOfRange _ -> "EnvironmentIndexOutOfRange"
    NonLiteralConstant _ -> "NonLiteralConstant"
    RapWithoutDummy -> "RapWithoutDummy"
    JoinWithoutControlFrame -> "JoinWithoutControlFrame"
    ReturnInsideBranch -> "ReturnInsideBranch"
    MissingJoin -> "MissingJoin"
    HaltWithEmptyStack -> "HaltWithEmptyStack"
    CellBudgetExhausted -> "CellBudgetExhausted"
    StepBudgetExhausted -> "StepBudgetExhausted"

-- | Every fault constructor name, for validating fault
-- expectations.
faultNames :: [Text]
faultNames =
  [ "StackUnderflow",
    "AppliedNonClosure",
    "CarOfNonPair",
    "CdrOfNonPair",
    "NotAnInteger",
    "NotABoolean",
    "NotAPicture",
    "DivisionByZero",
    "EnvironmentIndexOutOfRange",
    "NonLiteralConstant",
    "RapWithoutDummy",
    "JoinWithoutControlFrame",
    "ReturnInsideBranch",
    "MissingJoin",
    "HaltWithEmptyStack",
    "CellBudgetExhausted",
    "StepBudgetExhausted"
  ]

-- Parsing.

-- | One header field, with the line it was defined on.
data Field = Field
  { fieldLine :: Int,
    fieldKey :: Text,
    fieldValue :: Text
  }

-- | Parse a whole vector file (SPEC 6.1).
parseVector :: Text -> Either VectorError Vector
parseVector text = do
  (fields, program) <- splitHeader (numberedLines text)
  buildVector fields program
  where
    numberedLines =
      zip [1 ..] . map stripCarriageReturn . Text.lines
    stripCarriageReturn line =
      fromMaybe line (Text.stripSuffix "\r" line)

-- | Split the header from the program: field lines and
-- comment lines up to the first blank line, then the rest of
-- the file is the program.
splitHeader ::
  [(Int, Text)] -> Either VectorError ([Field], Text)
splitHeader = go []
  where
    go _ [] = Left MissingProgram
    go fields ((_, line) : rest)
      | isBlankLine line =
          if all (isBlankLine . snd) rest
            then Left MissingProgram
            else Right (reverse fields, Text.unlines (map snd rest))
    go fields ((lineNo, line) : rest)
      | isCommentLine line = go fields rest
      | otherwise = do
          field <- parseFieldLine lineNo line
          go (field : fields) rest

isBlankLine :: Text -> Bool
isBlankLine line = Text.null (Text.strip line)

isCommentLine :: Text -> Bool
isCommentLine line =
  case Text.uncons (Text.stripStart line) of
    Just (';', _) -> True
    _ -> False

-- | Parse one field line: a key, a colon, and a value.
parseFieldLine :: Int -> Text -> Either VectorError Field
parseFieldLine lineNo line =
  case Text.break (== ':') line of
    (key, rest)
      | not (Text.null rest) ->
          Right
            Field
              { fieldLine = lineNo,
                fieldKey = Text.strip key,
                fieldValue = Text.strip (Text.drop 1 rest)
              }
    _ -> Left (BadFieldLine lineNo (Text.strip line))

-- | Build a vector from its fields, checking the keys and
-- the field combinations of SPEC 6.1.
buildVector :: [Field] -> Text -> Either VectorError Vector
buildVector fields program = do
  checkKeys [] fields
  nameField <- requireField "name"
  let name = fieldValue nameField
  if Text.null name
    then Left (MalformedField (fieldLine nameField) "name" name)
    else Right ()
  expectField <- requireField "expect"
  expectation <- parseExpect expectField
  steps <- integerField "steps"
  cells <- integerField "cells"
  stepBudget <- budgetField "step-budget"
  cellBudget <- budgetField "cell-budget"
  clock <- integerField "clock"
  case clock of
    Just (field, reading)
      | reading > 86399 ->
          Left (ClockOutOfRange (fieldLine field) reading)
    _ -> Right ()
  sounds <- soundsField
  picture <- pictureField
  canonical <-
    case lookupField "canonical" fields of
      Nothing -> Right False
      Just field
        | fieldValue field == "true" -> Right True
        | otherwise ->
            Left
              ( MalformedField
                  (fieldLine field)
                  "canonical"
                  (fieldValue field)
              )
  case expectation of
    ExpectHalt _ ->
      case steps of
        Nothing -> Left (MissingField "steps")
        Just _ -> Right ()
    ExpectFault _ -> do
      case lookupField "steps" fields of
        Just field -> Left (StepsWithoutHalt (fieldLine field))
        Nothing -> Right ()
      case lookupField "cells" fields of
        Just field -> Left (CellsWithoutHalt (fieldLine field))
        Nothing -> Right ()
      case lookupField "sounds" fields of
        Just field -> Left (SoundsWithoutHalt (fieldLine field))
        Nothing -> Right ()
      case lookupField "picture" fields of
        Just field -> Left (PictureWithoutHalt (fieldLine field))
        Nothing -> Right ()
  pure
    Vector
      { vectorName = name,
        vectorExpect = expectation,
        vectorSteps = fieldNumber steps,
        vectorCells = fieldNumber cells,
        vectorStepBudget = fieldNumber stepBudget,
        vectorCellBudget = fieldNumber cellBudget,
        vectorClock = fieldNumber clock,
        vectorSounds = sounds,
        vectorPicture = picture,
        vectorCanonical = canonical,
        vectorProgram = program
      }
  where
    knownKeys =
      [ "name",
        "expect",
        "steps",
        "cells",
        "step-budget",
        "cell-budget",
        "clock",
        "sounds",
        "picture",
        "canonical"
      ]
    checkKeys _ [] = Right ()
    checkKeys seen (field : rest)
      | fieldKey field `notElem` knownKeys =
          Left (UnknownKey (fieldLine field) (fieldKey field))
      | fieldKey field `elem` seen =
          Left (DuplicateKey (fieldLine field) (fieldKey field))
      | otherwise = checkKeys (fieldKey field : seen) rest
    requireField key =
      case lookupField key fields of
        Just field -> Right field
        Nothing -> Left (MissingField key)
    integerField key =
      case lookupField key fields of
        Nothing -> Right Nothing
        Just field ->
          case parseNonNegative (fieldValue field) of
            Just number -> Right (Just (field, number))
            Nothing ->
              Left
                ( MalformedInteger
                    (fieldLine field)
                    key
                    (fieldValue field)
                )
    budgetField key = do
      parsed <- integerField key
      case parsed of
        Just (field, 0) -> Left (NonPositiveBudget (fieldLine field) key)
        _ -> Right parsed
    soundsField =
      case lookupField "sounds" fields of
        Nothing -> Right Nothing
        Just field ->
          case parseSounds (fieldValue field) of
            Just events -> Right (Just events)
            Nothing ->
              Left
                ( MalformedField
                    (fieldLine field)
                    "sounds"
                    (fieldValue field)
                )
    pictureField =
      case lookupField "picture" fields of
        Nothing -> Right Nothing
        Just field ->
          case parsePicture (fieldValue field) of
            Just rows -> Right (Just rows)
            Nothing ->
              Left
                ( MalformedField
                    (fieldLine field)
                    "picture"
                    (fieldValue field)
                )
    fieldNumber = fmap snd

lookupField :: Text -> [Field] -> Maybe Field
lookupField key fields =
  case filter ((== key) . fieldKey) fields of
    field : _ -> Just field
    [] -> Nothing

-- | Parse an expectation field: @halt@ and a value, or
-- @fault@ and a constructor name.
parseExpect :: Field -> Either VectorError Expectation
parseExpect field =
  let line = fieldLine field
      value = fieldValue field
   in case Text.stripPrefix "halt " value of
        Just notation ->
          ExpectHalt <$> parseValueNotation line (Text.strip notation)
        Nothing
          | value == "halt" -> Left (MalformedExpect line value)
          | otherwise ->
              case Text.stripPrefix "fault " value of
                Just written ->
                  let name = Text.strip written
                   in if name `elem` faultNames
                        then Right (ExpectFault name)
                        else Left (UnknownFault line name)
                Nothing
                  | value == "fault" -> Left (MalformedExpect line value)
                  | otherwise -> Left (MalformedExpect line value)

-- | Parse one value in the notation of SPEC 6.2, for
-- readers that need a value on its own (the inspector's
-- watches, SPEC 5.7): the whole text must be the value.
parseValueText :: Text -> Maybe ReadValue
parseValueText text =
  case parseValueNotation 0 text of
    Right value -> Just value
    Left _ -> Nothing

-- | Parse a sounds field value (SPEC 6.1): pitch:length
-- pairs separated by spaces.
parseSounds :: Text -> Maybe [SoundEvent]
parseSounds text = traverse parseSound (Text.words text)
  where
    parseSound word =
      case Text.splitOn ":" word of
        [pitchText, lengthText] ->
          SoundEvent <$> parseSigned pitchText <*> parseSigned lengthText
        _ -> Nothing

-- | Parse an integer with an optional leading minus.
parseSigned :: Text -> Maybe Integer
parseSigned text =
  case Text.stripPrefix "-" text of
    Just digits -> negate . toInteger <$> parseNonNegative digits
    Nothing -> toInteger <$> parseNonNegative text

-- | Parse a picture field value (SPEC 6.1): exactly seven
-- integers separated by spaces, the row masks.
parsePicture :: Text -> Maybe [Integer]
parsePicture text =
  case traverse parseSigned (Text.words text) of
    Just rows
      | length rows == 7 -> Just rows
    _ -> Nothing

-- | Parse a non-negative integer written in digits.
parseNonNegative :: Text -> Maybe Int
parseNonNegative text
  | Text.null text || not (Text.all isDigit text) = Nothing
  | otherwise =
      Just
        ( Text.foldl'
            (\acc char -> acc * 10 + digitToInt char)
            0
            text
        )

-- The value notation (SPEC 6.2).

-- | A token of the value notation.
data ValueToken
  = VOpen
  | VClose
  | VDot
  | VAtom Text
  | VString Text
  deriving (Eq, Show)

-- | Parse the value notation; any failure is reported
-- against the whole notation as written.
parseValueNotation :: Int -> Text -> Either VectorError ReadValue
parseValueNotation line notation =
  case tokenizeValue (Text.unpack notation) of
    Nothing -> Left (MalformedValue line notation)
    Just tokens ->
      case parseValue tokens of
        Just (value, []) -> Right value
        _ -> Left (MalformedValue line notation)

-- | Tokenise the value notation. A dot is always its own
-- token; a word runs until whitespace, a parenthesis or a
-- dot.
tokenizeValue :: String -> Maybe [ValueToken]
tokenizeValue [] = Just []
tokenizeValue (char : rest)
  | char == ' ' || char == '\t' = tokenizeValue rest
  | char == '(' = (VOpen :) <$> tokenizeValue rest
  | char == ')' = (VClose :) <$> tokenizeValue rest
  | char == '.' = (VDot :) <$> tokenizeValue rest
  | char == '"' = do
      (decoded, rest') <- scanValueString rest
      (VString (Text.pack decoded) :) <$> tokenizeValue rest'
  | otherwise =
      let (word, rest') =
            span
              ( \c ->
                  c /= ' ' && c /= '\t' && c /= '(' && c /= ')' && c /= '.'
              )
              (char : rest)
       in (VAtom (Text.pack word) :) <$> tokenizeValue rest'

-- | Scan a text literal in the value notation, with the
-- escapes of SPEC 2.1: the decoded characters and the input
-- after the closing quote.
scanValueString :: String -> Maybe (String, String)
scanValueString chars =
  case chars of
    [] -> Nothing
    '"' : rest -> Just ([], rest)
    '\\' : esc : rest ->
      case esc of
        '"' -> step '"' rest
        '\\' -> step '\\' rest
        'n' -> step '\n' rest
        't' -> step '\t' rest
        'u' ->
          case rest of
            a : b : c : d : rest'
              | all isHexDigit [a, b, c, d] ->
                  step (chr (hexValue [a, b, c, d])) rest'
            _ -> Nothing
        _ -> Nothing
    ['\\'] -> Nothing
    char : rest -> step char rest
  where
    step char rest = do
      (decoded, rest') <- scanValueString rest
      pure (char : decoded, rest')
    hexValue =
      foldl (\acc digit -> acc * 16 + digitToInt digit) 0

-- | Parse one value from the front of the token list,
-- returning the value and the remaining tokens.
parseValue :: [ValueToken] -> Maybe (ReadValue, [ValueToken])
parseValue tokens =
  case tokens of
    VAtom word : rest -> do
      value <- atomValue word
      pure (value, rest)
    VString text : rest -> Just (RText text, rest)
    VOpen : rest -> parseList [] rest
    _ -> Nothing

-- | Parse a list body after its opening parenthesis: items
-- up to the closing parenthesis, or items, a dot, one value
-- and the closing parenthesis.
parseList :: [ReadValue] -> [ValueToken] -> Maybe (ReadValue, [ValueToken])
parseList items tokens =
  case tokens of
    VClose : rest -> Just (buildList items RNil, rest)
    VDot : rest -> do
      (tailValue, rest') <- parseValue rest
      case rest' of
        VClose : rest'' -> Just (buildList items tailValue, rest'')
        _ -> Nothing
    _ -> do
      (item, rest) <- parseValue tokens
      parseList (item : items) rest
  where
    buildList reversedItems tailValue =
      foldl (flip RPair) tailValue reversedItems

-- | The value of an atom of the notation.
atomValue :: Text -> Maybe ReadValue
atomValue word =
  case word of
    "true" -> Just (RBool True)
    "false" -> Just (RBool False)
    "nil" -> Just RNil
    "<closure>" -> Just RClosure
    "<dummy>" -> Just RDummy
    _ -> RInt <$> parseInteger word

-- | Parse a token as an integer: an optional minus sign and
-- at least one digit, nothing else.
parseInteger :: Text -> Maybe Integer
parseInteger token =
  let (sign, digits) =
        case Text.uncons token of
          Just ('-', rest) -> (-1, rest)
          _ -> (1, token)
   in if Text.null digits || not (Text.all isDigit digits)
        then Nothing
        else
          Just
            ( sign
                * Text.foldl'
                  ( \acc char ->
                      acc * 10 + toInteger (digitToInt char)
                  )
                  0
                  digits
            )

-- Checking.

-- | Assemble and run a vector's program under its budgets,
-- and compare the outcome with its expectation. 'Nothing' is
-- a pass.
checkVector :: Vector -> Maybe CheckFailure
checkVector vector =
  case assemble (vectorProgram vector) of
    Left err -> Just (AssemblyFailed err)
    Right code
      | vectorCanonical vector
          && disassemble code /= Right (vectorProgram vector) ->
          Just NotCanonical
      | otherwise -> checkOutcome vector code

-- | Run an assembled vector's program under its budgets
-- and compare the outcome with the vector's expectation.
checkOutcome :: Vector -> Code -> Maybe CheckFailure
checkOutcome vector code =
  let config =
        defaultConfig
          { configCellBudget =
              fromMaybe
                (configCellBudget defaultConfig)
                (vectorCellBudget vector),
            configStepBudget = vectorStepBudget vector,
            configClock =
              maybe
                (configClock defaultConfig)
                toInteger
                (vectorClock vector)
          }
   in case runMachine config code of
        Halted value steps cells heap sounds picture ->
          case vectorExpect vector of
            ExpectFault name ->
              Just (ExpectedFaultGotHalt name (readBack heap value))
            ExpectHalt expected ->
              let actual = readBack heap value
               in if actual /= expected
                    then Just (WrongValue expected actual)
                    else
                      case checkCount
                        WrongSteps
                        (vectorSteps vector)
                        steps of
                        Just failure -> Just failure
                        Nothing ->
                          case checkCount
                            WrongCells
                            (vectorCells vector)
                            cells of
                            Just failure -> Just failure
                            Nothing ->
                              case vectorSounds vector of
                                Just wanted
                                  | wanted /= sounds ->
                                      Just (WrongSounds wanted sounds)
                                _ ->
                                  case vectorPicture vector of
                                    Just wanted
                                      | Just wanted /= picture ->
                                          Just
                                            ( WrongPicture
                                                (Just wanted)
                                                picture
                                            )
                                    _ -> Nothing
        Faulted fault ->
          case vectorExpect vector of
            ExpectHalt _ -> Just (ExpectedHaltGotFault fault)
            ExpectFault name
              | faultConstructor fault == name -> Nothing
              | otherwise -> Just (WrongFaultName name fault)
  where
    checkCount build expected actual =
      case expected of
        Just wanted
          | wanted /= actual -> Just (build wanted actual)
        _ -> Nothing
