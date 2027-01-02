{-# LANGUAGE OverloadedStrings #-}

-- | The functional assembler and disassembler (SPEC section
-- 2). The assembler parses a whole program text into
-- instructions; the disassembler prints a program in the
-- canonical form of SPEC 2.5. Both are pure and total: every
-- failure is a named error value.
module Fc1500.Asm
  ( assemble,
    assembleBlocks,
    disassemble,
    programBlocks,
    AsmError (..),
    DisasmError (..),
  )
where

import Control.Monad (void)
import Control.Monad.State.Strict
  ( evalStateT,
    execStateT,
    get,
    gets,
    lift,
    modify,
  )
import Data.Char (chr, digitToInt, isAsciiLower, isDigit, isHexDigit, ord)
import Data.Map.Strict (Map)
import Data.Maybe (fromMaybe)
import qualified Data.Map.Strict as Map
import Data.Set (Set)
import qualified Data.Set as Set
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Value (Code, Instruction (..), Value (..), isLiteral)

-- | An assembly error (SPEC 2.6): the first error the
-- assembler meets in reading order, with the line it was
-- found on.
data AsmError
  = -- | A mnemonic the instruction set does not have.
    UnknownMnemonic Int Text
  | -- | A mnemonic with the wrong number of operands: the
    -- line, the mnemonic, the expected and the actual count.
    WrongArity Int Text Int Int
  | -- | A token that is not an integer where an integer was
    -- expected.
    BadInteger Int Text
  | -- | An LD index below zero.
    NegativeIndex Int Integer
  | -- | A text literal with no closing quote on its line.
    UnterminatedString Int
  | -- | A backslash escape that is not one of the escapes of
    -- SPEC 2.1; the character after the backslash.
    BadEscape Int Char
  | -- | A @\\u@ escape whose four characters are not all
    -- hexadecimal digits; the characters as written.
    BadUnicodeEscape Int Text
  | -- | A bare word that is not @true@, @false@ or @nil@
    -- where LDC expects a literal.
    MalformedLiteral Int Text
  | -- | A token that is not a label where a block name was
    -- expected.
    BadLabel Int Text
  | -- | A label defined by two headers.
    DuplicateLabel Int Text
  | -- | A label named by an instruction but defined by no
    -- header.
    UndefinedLabel Int Text
  | -- | A chain of block references that refers back to a
    -- block already being resolved (SPEC 2.3).
    CyclicReference Text
  deriving (Eq, Show)

-- | A disassembly error: a program with no text form.
newtype DisasmError
  = -- | An LDC constant that is not a literal (SPEC 2.5).
    NonLiteralConstant Value
  deriving (Eq, Show)

-- | An instruction as parsed, before block references are
-- resolved: the plain instructions are already final; LDF and
-- SEL carry the labels they name, with their line numbers for
-- error reports.
data RawInstruction
  = RawPlain Instruction
  | RawLdf Int Text
  | RawSel Int Text Text

-- | Assemble a whole program text (SPEC 2.5).
assemble :: Text -> Either AsmError Code
assemble text = do
  (mainRaw, blocks) <- parseBlocks text
  resolveProgram mainRaw blocks

-- | Assemble a program keeping its blocks apart: the main
-- block first, under the name "main", then every labeled
-- block under its source label, each resolved against the
-- whole program. This is the provenance the inspector's
-- application watches name (SPEC 5.7): a closure's code is
-- one of these blocks' code.
assembleBlocks :: Text -> Either AsmError [(Text, Code)]
assembleBlocks text = do
  (mainRaw, blocks) <- parseBlocks text
  main <- resolveProgram mainRaw blocks
  labeled <-
    traverse
      (\(label, raw) -> (label,) <$> resolveProgram raw blocks)
      (Map.toAscList blocks)
  pure (("main", main) : labeled)

-- Parsing: lines into blocks of raw instructions.

-- | Split a program text into the main block's raw
-- instructions and the labeled blocks, in reading order.
parseBlocks ::
  Text ->
  Either AsmError ([RawInstruction], Map Text [RawInstruction])
parseBlocks text = finish <$> foldLines
  where
    finish (mainRev, blocks, _) =
      ( reverse mainRev,
        Map.map reverse blocks
      )
    foldLines =
      foldl
        stepLine
        (Right ([], Map.empty, Nothing))
        (zip [1 ..] (map stripCarriageReturn (Text.lines text)))
    stripCarriageReturn line =
      fromMaybe line (Text.stripSuffix "\r" line)
    stepLine acc (lineNo, line) =
      acc >>= \(mainRev, blocks, current) ->
        case splitHeader line of
          Just (label, remainder) ->
            case tokenizeLine lineNo remainder of
              Right [] ->
                if Map.member label blocks
                  then Left (DuplicateLabel lineNo label)
                  else
                    Right
                      ( mainRev,
                        Map.insert label [] blocks,
                        Just label
                      )
              _ -> addInstruction lineNo line mainRev blocks current
          Nothing -> addInstruction lineNo line mainRev blocks current
    addInstruction lineNo line mainRev blocks current = do
      tokens <- tokenizeLine lineNo line
      case tokens of
        [] -> Right (mainRev, blocks, current)
        _ -> do
          raw <- parseInstruction lineNo tokens
          case current of
            Nothing -> Right (raw : mainRev, blocks, current)
            Just label ->
              Right
                ( mainRev,
                  Map.adjust (raw :) label blocks,
                  current
                )

-- | If a line is a block header — a label and a colon, with
-- nothing after but whitespace and a comment — return the
-- label and the rest of the line.
splitHeader :: Text -> Maybe (Text, Text)
splitHeader line =
  let stripped = Text.dropWhile isBlank line
   in case Text.uncons stripped of
        Just (first, rest)
          | isLowerAscii first ->
              let (name, after) = Text.span isLabelChar rest
               in case Text.uncons after of
                    Just (':', remainder) ->
                      Just (Text.cons first name, remainder)
                    _ -> Nothing
        _ -> Nothing

isBlank :: Char -> Bool
isBlank char = char == ' ' || char == '\t'

isLowerAscii :: Char -> Bool
isLowerAscii = isAsciiLower

isLabelChar :: Char -> Bool
isLabelChar char =
  isLowerAscii char
    || isDigit char
    || char == '-'

isValidLabel :: Text -> Bool
isValidLabel label =
  case Text.uncons label of
    Just (first, rest) ->
      isLowerAscii first && Text.all isLabelChar rest
    Nothing -> False

-- Tokens.

-- | A token of an instruction line: a bare word, or a text
-- literal with its escapes already decoded.
data Token
  = WordTok Text
  | TextTok Text
  deriving (Eq, Show)

-- | Tokenise one line. A semicolon outside a text literal
-- starts a comment and ends the line.
tokenizeLine :: Int -> Text -> Either AsmError [Token]
tokenizeLine lineNo line = scan (Text.unpack line)
  where
    scan [] = Right []
    scan (';' : _) = Right []
    scan (char : rest)
      | isBlank char = scan rest
      | char == '"' = do
          (decoded, rest') <- scanString lineNo rest
          tokens <- scan rest'
          pure (TextTok (Text.pack decoded) : tokens)
      | otherwise =
          let (word, rest') =
                span
                  (\c -> not (isBlank c) && c /= ';')
                  (char : rest)
           in (WordTok (Text.pack word) :) <$> scan rest'

-- | Scan a text literal's body, up to its closing quote:
-- the decoded characters and the input after the quote.
scanString :: Int -> String -> Either AsmError (String, String)
scanString lineNo chars =
  case chars of
    [] -> Left (UnterminatedString lineNo)
    '"' : rest -> Right ([], rest)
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
            _ -> Left (BadUnicodeEscape lineNo (Text.pack (take 4 rest)))
        other -> Left (BadEscape lineNo other)
    ['\\'] -> Left (UnterminatedString lineNo)
    char : rest -> step char rest
  where
    step char rest = do
      (decoded, rest') <- scanString lineNo rest
      pure (char : decoded, rest')
    hexValue =
      foldl (\acc digit -> acc * 16 + digitToInt digit) 0

-- Instructions.

-- | Parse one instruction line's tokens.
parseInstruction :: Int -> [Token] -> Either AsmError RawInstruction
parseInstruction lineNo tokens =
  case tokens of
    WordTok mnemonic : operands ->
      dispatchInstruction lineNo mnemonic operands
    TextTok text : _ -> Left (UnknownMnemonic lineNo text)
    [] -> Left (UnknownMnemonic lineNo Text.empty)

-- | Dispatch on the mnemonic of an instruction line.
dispatchInstruction ::
  Int -> Text -> [Token] -> Either AsmError RawInstruction
dispatchInstruction lineNo mnemonic operands =
  case mnemonic of
    "LDC" -> do
      operand <- single
      value <- literalOperand operand
      pure (RawPlain (Ldc value))
    "LD" -> do
      operand <- single
      index <- indexOperand operand
      pure (RawPlain (Ld index))
    "LDF" -> do
      operand <- single
      label <- labelOperand operand
      pure (RawLdf lineNo label)
    "SEL" -> do
      pair <- exactly 2
      case pair of
        [thenToken, elseToken] -> do
          thenLabel <- labelOperand thenToken
          elseLabel <- labelOperand elseToken
          pure (RawSel lineNo thenLabel elseLabel)
        _ -> Left (WrongArity lineNo mnemonic 2 (length operands))
    "DUM" -> nullary Dum
    "AP" -> nullary Ap
    "RAP" -> nullary Rap
    "RTN" -> nullary Rtn
    "JOIN" -> nullary Join
    "ADD" -> nullary Add
    "SUB" -> nullary Sub
    "MUL" -> nullary Mul
    "DIV" -> nullary Div
    "REM" -> nullary Rem
    "EQ" -> nullary Eq
    "LT" -> nullary Lt
    "GT" -> nullary Gt
    "CONS" -> nullary Cons
    "CAR" -> nullary Car
    "CDR" -> nullary Cdr
    "ATOM" -> nullary Atom
    "TIME" -> nullary Time
    "BEEP" -> nullary Beep
    "SHOW" -> nullary Show
    "STOP" -> nullary Stop
    _ -> Left (UnknownMnemonic lineNo mnemonic)
  where
    exactly expected
      | length operands == expected = Right operands
      | otherwise =
          Left (WrongArity lineNo mnemonic expected (length operands))
    single =
      case operands of
        [token] -> Right token
        _ -> Left (WrongArity lineNo mnemonic 1 (length operands))
    nullary instruction = do
      void (exactly 0)
      pure (RawPlain instruction)
    literalOperand token =
      case token of
        TextTok text -> Right (VText text)
        WordTok word ->
          case word of
            "true" -> Right (VBool True)
            "false" -> Right (VBool False)
            "nil" -> Right VNil
            _ ->
              case parseInteger word of
                Just number -> Right (VInt number)
                Nothing -> Left (MalformedLiteral lineNo word)
    indexOperand token =
      case token of
        WordTok word ->
          case parseInteger word of
            Just number
              | number < 0 -> Left (NegativeIndex lineNo number)
              | otherwise -> Right (fromInteger number)
            Nothing -> Left (BadInteger lineNo word)
        TextTok text -> Left (BadInteger lineNo text)
    labelOperand token =
      case token of
        WordTok word
          | isValidLabel word -> Right word
          | otherwise -> Left (BadLabel lineNo word)
        TextTok text -> Left (BadLabel lineNo text)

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

-- Resolution: raw instructions into code.

-- | The resolver's state: the blocks already resolved, and
-- the blocks on the path being resolved (for cycle reports).
data ResolveState = ResolveState
  { resolvedBlocks :: Map Text Code,
    resolvingBlocks :: Set Text
  }

-- | Resolve the main block's raw instructions into code,
-- resolving every block it names (and, transitively, every
-- block those name).
resolveProgram ::
  [RawInstruction] ->
  Map Text [RawInstruction] ->
  Either AsmError Code
resolveProgram mainRaw blocks =
  evalStateT
    (traverse resolveInstruction mainRaw)
    (ResolveState Map.empty Set.empty)
  where
    resolveInstruction raw =
      case raw of
        RawPlain instruction -> pure instruction
        RawLdf line label -> Ldf <$> resolveBlock line label
        RawSel line thenLabel elseLabel ->
          Sel <$> resolveBlock line thenLabel <*> resolveBlock line elseLabel
    resolveBlock line label = do
      state <- get
      case Map.lookup label (resolvedBlocks state) of
        Just code -> pure code
        Nothing
          | Set.member label (resolvingBlocks state) ->
              lift (Left (CyclicReference label))
          | otherwise ->
              case Map.lookup label blocks of
                Nothing -> lift (Left (UndefinedLabel line label))
                Just raw -> do
                  modify
                    ( \working ->
                        working
                          { resolvingBlocks =
                              Set.insert label (resolvingBlocks working)
                          }
                    )
                  code <- traverse resolveInstruction raw
                  modify
                    ( \working ->
                        working
                          { resolvingBlocks =
                              Set.delete label (resolvingBlocks working),
                            resolvedBlocks =
                              Map.insert label code (resolvedBlocks working)
                          }
                    )
                  pure code

-- Disassembly.

-- | Print a program in the canonical form of SPEC 2.5.
disassemble :: Code -> Either DisasmError Text
disassemble code = do
  blocks <- assignLabels code
  pure (renderProgram code blocks)

-- | Every block of a program with its canonical name: the
-- main block first, under the name "main", then the labeled
-- blocks in assignment order - the order 'disassemble'
-- prints them, under the names it prints. Identical blocks
-- share one name, as they share one printed block.
programBlocks :: Code -> Either DisasmError [(Text, Code)]
programBlocks code = do
  blocks <- assignLabels code
  pure (("main", code) : blocks)

-- | The labeller's state: which code lists already have a
-- label, the labeled blocks in assignment order, the next
-- label number, and the blocks whose own instructions have
-- not been traversed yet.
data LabelState = LabelState
  { labelOf :: [(Code, Text)],
    labeledBlocks :: [(Text, Code)],
    nextLabel :: Int,
    pendingBlocks :: [Code]
  }

-- | Assign a label to every block a program reaches, in
-- first-needed order, checking on the way that every LDC
-- constant is a literal.
assignLabels :: Code -> Either DisasmError [(Text, Code)]
assignLabels code = do
  final <-
    execStateT
      (traverseCode code >> drainQueue)
      (LabelState [] [] 1 [])
  pure (labeledBlocks final)
  where
    drainQueue = do
      pending <- gets pendingBlocks
      case pending of
        [] -> pure ()
        block : rest -> do
          modify (\working -> working {pendingBlocks = rest})
          traverseCode block
          drainQueue
    traverseCode = mapM_ traverseInstruction
    traverseInstruction instruction =
      case instruction of
        Ldc value
          | not (isLiteral value) ->
              lift (Left (NonLiteralConstant value))
        Ldf body -> ensureLabel body
        Sel thenCode elseCode -> ensureLabel thenCode >> ensureLabel elseCode
        _ -> pure ()
    ensureLabel body = do
      known <- gets labelOf
      case lookup body known of
        Just _ -> pure ()
        Nothing -> do
          number <- gets nextLabel
          let name = "b" <> Text.pack (show number)
          modify
            ( \working ->
                working
                  { labelOf = (body, name) : labelOf working,
                    labeledBlocks =
                      labeledBlocks working <> [(name, body)],
                    nextLabel = number + 1,
                    pendingBlocks = pendingBlocks working <> [body]
                  }
            )

-- | Render a program with its labeled blocks in canonical
-- form: the main block first, then each block in assignment
-- order, preceded by a blank line and its header, its
-- instructions indented by two spaces.
renderProgram :: Code -> [(Text, Code)] -> Text
renderProgram code blocks =
  let labels = [(body, name) | (name, body) <- blocks]
      mainLines = map (renderInstruction labels) code
      blockLines (name, body) =
        "" : (name <> ":") : map (("  " <>) . renderInstruction labels) body
      allLines = mainLines <> concatMap blockLines blocks
   in if null allLines
        then Text.empty
        else Text.intercalate "\n" allLines <> "\n"

-- | Render one instruction. Every block a rendered program
-- refers to has a label, because 'assignLabels' traversed the
-- whole program first; the fallback name is unreachable.
renderInstruction :: [(Code, Text)] -> Instruction -> Text
renderInstruction labels instruction =
  case instruction of
    Ldc value -> "LDC " <> renderLiteral value
    Ld index -> "LD " <> Text.pack (show index)
    Ldf body -> "LDF " <> labelFor body
    Sel thenCode elseCode ->
      "SEL " <> labelFor thenCode <> " " <> labelFor elseCode
    Dum -> "DUM"
    Ap -> "AP"
    Rap -> "RAP"
    Rtn -> "RTN"
    Join -> "JOIN"
    Add -> "ADD"
    Sub -> "SUB"
    Mul -> "MUL"
    Div -> "DIV"
    Rem -> "REM"
    Eq -> "EQ"
    Lt -> "LT"
    Gt -> "GT"
    Cons -> "CONS"
    Car -> "CAR"
    Cdr -> "CDR"
    Atom -> "ATOM"
    Time -> "TIME"
    Beep -> "BEEP"
    Show -> "SHOW"
    Stop -> "STOP"
  where
    labelFor body = fromMaybe "b0" (lookup body labels)

-- | Render a literal in its shortest form (SPEC 2.5). Only
-- literals are rendered: 'assignLabels' has already rejected
-- any other LDC constant in the program, and no other
-- instruction carries a value.
renderLiteral :: Value -> Text
renderLiteral value =
  case value of
    VInt number -> Text.pack (show number)
    VBool True -> "true"
    VBool False -> "false"
    VText text -> "\"" <> Text.concatMap escapeChar text <> "\""
    VNil -> "nil"
    VPair _ -> Text.empty
    VClosure _ -> Text.empty
    VDummy -> Text.empty

-- | Escape one character of a text literal for the canonical
-- form: the named escapes where they exist, a @\\u@ escape
-- with four uppercase hexadecimal digits for the other
-- characters below U+0020 and for U+007F, the character itself
-- otherwise.
escapeChar :: Char -> Text
escapeChar char =
  case char of
    '"' -> "\\\""
    '\\' -> "\\\\"
    '\n' -> "\\n"
    '\t' -> "\\t"
    _
      | char < '\x20' || char == '\x7f' ->
          "\\u" <> hex4 (ord char)
      | otherwise -> Text.singleton char
  where
    hex4 number =
      Text.pack
        [ hexDigit (number `div` 4096 `mod` 16),
          hexDigit (number `div` 256 `mod` 16),
          hexDigit (number `div` 16 `mod` 16),
          hexDigit (number `mod` 16)
        ]
    hexDigit digit
      | digit < 10 = chr (ord '0' + digit)
      | otherwise = chr (ord 'A' + digit - 10)
