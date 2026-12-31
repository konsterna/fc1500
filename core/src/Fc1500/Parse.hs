{-# LANGUAGE OverloadedStrings #-}

-- | The hand-written parser for FUNDAMENTAL (SPEC section
-- 3): a lexer and a recursive-descent parser that read a
-- program text into the abstract syntax of "Fc1500.Lang".
-- Every failure is a 'ParseError' with the position of the
-- first error in reading order (SPEC 3.7). No regular
-- expressions are used anywhere.
module Fc1500.Parse
  ( parseProgram,
    parseExpression,
  )
where

import Control.Monad (void)
import Control.Monad.State.Strict
  ( StateT,
    evalStateT,
    get,
    lift,
    put,
  )
import Data.Char
  ( chr,
    digitToInt,
    isAsciiLower,
    isAsciiUpper,
    isDigit,
    isHexDigit,
    toUpper,
  )
import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Lang
  ( BinOp (..),
    Definition (..),
    Expr (..),
    ParseError (..),
  )

-- | Parse a whole program text (SPEC 3.3) into its
-- definitions.
parseProgram :: Text -> Either ParseError [Definition]
parseProgram text = do
  tokens <- tokenize text
  evalStateT pDefinitions tokens

-- | Parse a single expression, as entered in RUN mode
-- (SPEC 3.1), requiring the whole text to be the
-- expression.
parseExpression :: Text -> Either ParseError Expr
parseExpression text = do
  tokens <- tokenize text
  evalStateT pWholeExpression tokens

-- Tokens

-- | A lexical token. Names are held in the canonical
-- uppercase form of SPEC 3.2; text literals are held with
-- their escapes already decoded.
data Tok
  = TInt Integer
  | TText Text
  | TName Text
  | TLet
  | TDef
  | TIf
  | TThen
  | TElse
  | TAnd
  | TOr
  | TNot
  | TMod
  | TTrue
  | TFalse
  | TNil
  | TEq
  | TNe
  | TLt
  | TGt
  | TLe
  | TGe
  | TPlus
  | TMinus
  | TStar
  | TSlash
  | TLParen
  | TRParen
  | TComma
  | -- | The end of the text; the lexer appends exactly one,
    -- carrying the position just past the last character.
    TEnd
  deriving (Eq, Show)

-- | A token with the 1-based line and column at which it
-- starts.
data Token = Token
  { tokenLine :: Int,
    tokenColumn :: Int,
    tokenKind :: Tok
  }
  deriving (Eq, Show)

-- | How a token reads in an error message.
describe :: Token -> Text
describe token = case tokenKind token of
  TInt _ -> "an integer literal"
  TText _ -> "a text literal"
  TName name -> "the name " <> name
  TLet -> "the keyword LET"
  TDef -> "the keyword DEF"
  TIf -> "the keyword IF"
  TThen -> "the keyword THEN"
  TElse -> "the keyword ELSE"
  TAnd -> "the keyword AND"
  TOr -> "the keyword OR"
  TNot -> "the keyword NOT"
  TMod -> "the keyword MOD"
  TTrue -> "TRUE"
  TFalse -> "FALSE"
  TNil -> "NIL"
  TEq -> "'='"
  TNe -> "'<>'"
  TLt -> "'<'"
  TGt -> "'>'"
  TLe -> "'<='"
  TGe -> "'>='"
  TPlus -> "'+'"
  TMinus -> "'-'"
  TStar -> "'*'"
  TSlash -> "'/'"
  TLParen -> "'('"
  TRParen -> "')'"
  TComma -> "','"
  TEnd -> "the end of the text"

-- The lexer

tokenize :: Text -> Either ParseError [Token]
tokenize = lexFrom 1 1 . Text.unpack

lexFrom :: Int -> Int -> String -> Either ParseError [Token]
lexFrom line col [] = Right [Token line col TEnd]
lexFrom line col (c : rest)
  | c == ' ' || c == '\t' || c == '\r' = lexFrom line (col + 1) rest
  | c == '\n' = lexFrom (line + 1) 1 rest
  | isDigit c =
      let (digits, rest') = span isDigit (c : rest)
          value = foldl (\acc d -> acc * 10 + toInteger (digitToInt d)) 0 digits
       in (Token line col (TInt value) :) <$> lexFrom line (col + length digits) rest'
  | isAsciiLetter c =
      let (word, rest') = span isNameChar (c : rest)
          upper = map toUpper word
       in case upper of
            "REM" ->
              let (comment, rest'') = span (/= '\n') rest'
               in lexFrom line (col + length word + length comment) rest''
            _ ->
              (Token line col (wordToken upper) :)
                <$> lexFrom line (col + length word) rest'
  | c == '"' = do
      (token, width, rest') <- lexText line col rest
      (token :) <$> lexFrom line (col + width) rest'
  | c == '=' = emit TEq 1 rest
  | c == '<' = case rest of
      ('>' : rest') -> emit TNe 2 rest'
      ('=' : rest') -> emit TLe 2 rest'
      _ -> emit TLt 1 rest
  | c == '>' = case rest of
      ('=' : rest') -> emit TGe 2 rest'
      _ -> emit TGt 1 rest
  | c == '+' = emit TPlus 1 rest
  | c == '-' = emit TMinus 1 rest
  | c == '*' = emit TStar 1 rest
  | c == '/' = emit TSlash 1 rest
  | c == '(' = emit TLParen 1 rest
  | c == ')' = emit TRParen 1 rest
  | c == ',' = emit TComma 1 rest
  | otherwise =
      Left (ParseError line col ("unexpected character " <> Text.singleton c))
  where
    emit kind width rest' =
      (Token line col kind :) <$> lexFrom line (col + width) rest'
    isAsciiLetter ch = isAsciiUpper ch || isAsciiLower ch
    isNameChar ch = isAsciiLetter ch || isDigit ch

-- | The token for a word, read in its uppercase form: a
-- keyword or literal word where the word is one, and a
-- name otherwise.
wordToken :: String -> Tok
wordToken word = case word of
  "LET" -> TLet
  "DEF" -> TDef
  "IF" -> TIf
  "THEN" -> TThen
  "ELSE" -> TElse
  "AND" -> TAnd
  "OR" -> TOr
  "NOT" -> TNot
  "MOD" -> TMod
  "TRUE" -> TTrue
  "FALSE" -> TFalse
  "NIL" -> TNil
  _ -> TName (Text.pack word)

-- | Lex a text literal whose opening quote is at the
-- given line and column; the input is the text after the
-- quote. Returns the token, the width consumed including
-- both quotes, and the remaining input. An unterminated
-- literal is an error at the opening quote (SPEC 3.7).
lexText :: Int -> Int -> String -> Either ParseError (Token, Int, String)
lexText line col = go (col + 1) []
  where
    go _ _ [] = Left (ParseError line col "unterminated text literal")
    go curCol acc (c : rest) = case c of
      '"' ->
        Right
          ( Token line col (TText (Text.pack (reverse acc))),
            curCol + 1 - col,
            rest
          )
      '\n' -> Left (ParseError line col "unterminated text literal")
      '\\' -> case rest of
        [] -> Left (ParseError line col "unterminated text literal")
        (e : rest') -> case e of
          '"' -> go (curCol + 2) ('"' : acc) rest'
          '\\' -> go (curCol + 2) ('\\' : acc) rest'
          'n' -> go (curCol + 2) ('\n' : acc) rest'
          't' -> go (curCol + 2) ('\t' : acc) rest'
          'u' -> case splitAt 4 rest' of
            (digits, rest'')
              | length digits == 4 && all isHexDigit digits ->
                  let code = foldl (\a d -> a * 16 + digitToInt d) 0 digits
                   in go (curCol + 6) (chr code : acc) rest''
            (digits, _) ->
              Left
                ( ParseError
                    line
                    (curCol + 2 + length (takeWhile isHexDigit digits))
                    "a \\u escape needs four hexadecimal digits"
                )
          _ ->
            Left
              ( ParseError
                  line
                  (curCol + 1)
                  ("unknown escape " <> Text.pack ['\\', e])
              )
      _ -> go (curCol + 1) (c : acc) rest

-- The parser

type Parser a = StateT [Token] (Either ParseError) a

-- | Fail at the given token: what was expected, and what
-- was found instead.
parseFail :: Token -> Text -> Parser a
parseFail token expected =
  lift
    ( Left
        ( ParseError
            (tokenLine token)
            (tokenColumn token)
            (expected <> " but found " <> describe token)
        )
    )

peekToken :: Parser Token
peekToken = do
  tokens <- get
  case tokens of
    (token : _) -> pure token
    [] -> lift (Left (ParseError 0 0 "internal error: the token list is empty"))

takeToken :: Parser Token
takeToken = do
  tokens <- get
  case tokens of
    (token : rest) -> do
      put rest
      pure token
    [] -> lift (Left (ParseError 0 0 "internal error: the token list is empty"))

-- | Consume one token of the expected kind.
expectToken :: Tok -> Text -> Parser ()
expectToken kind label = do
  token <- peekToken
  if tokenKind token == kind
    then void takeToken
    else parseFail token ("expected " <> label)

-- | Consume a name, described by what it is a name of.
pName :: Text -> Parser Text
pName what = do
  token <- peekToken
  case tokenKind token of
    TName name -> do
      void takeToken
      pure name
    _ -> parseFail token ("expected " <> what)

pDefinitions :: Parser [Definition]
pDefinitions = do
  token <- peekToken
  case tokenKind token of
    TEnd -> pure []
    TLet -> do
      definition <- pValueDef
      definitions <- pDefinitions
      pure (definition : definitions)
    TDef -> do
      definition <- pFunctionDef
      definitions <- pDefinitions
      pure (definition : definitions)
    _ -> parseFail token "expected LET or DEF"

pValueDef :: Parser Definition
pValueDef = do
  void takeToken
  name <- pName "a name after LET"
  expectToken TEq "'='"
  ValueDef name <$> pExpression'

pFunctionDef :: Parser Definition
pFunctionDef = do
  void takeToken
  name <- pName "a name after DEF"
  expectToken TLParen "'('"
  first <- pName "a parameter name"
  rest <- pMoreParams
  expectToken TRParen "')'"
  expectToken TEq "'='"
  FunctionDef name (first : rest) <$> pExpression'
  where
    pMoreParams = do
      token <- peekToken
      case tokenKind token of
        TComma -> do
          void takeToken
          param <- pName "a parameter name"
          params <- pMoreParams
          pure (param : params)
        _ -> pure []

pWholeExpression :: Parser Expr
pWholeExpression = do
  expr <- pExpression'
  token <- peekToken
  case tokenKind token of
    TEnd -> pure expr
    _ -> parseFail token "expected the end of the text"

-- | The expression grammar of SPEC 3.3, one function per
-- level, loosest first.
pExpression' :: Parser Expr
pExpression' = do
  token <- peekToken
  case tokenKind token of
    TIf -> do
      void takeToken
      condition <- pExpression'
      expectToken TThen "THEN"
      thenBranch <- pExpression'
      expectToken TElse "ELSE"
      If condition thenBranch <$> pExpression'
    _ -> pOr

pOr :: Parser Expr
pOr = do
  first <- pAnd
  loop first
  where
    loop left = do
      token <- peekToken
      case tokenKind token of
        TOr -> do
          void takeToken
          right <- pAnd
          loop (Binary Or left right)
        _ -> pure left

pAnd :: Parser Expr
pAnd = do
  first <- pNot
  loop first
  where
    loop left = do
      token <- peekToken
      case tokenKind token of
        TAnd -> do
          void takeToken
          right <- pNot
          loop (Binary And left right)
        _ -> pure left

pNot :: Parser Expr
pNot = do
  token <- peekToken
  case tokenKind token of
    TNot -> do
      void takeToken
      Not <$> pNot
    _ -> pComparison

pComparison :: Parser Expr
pComparison = do
  left <- pAdditive
  token <- peekToken
  case tokenKind token of
    TEq -> finish Equal left
    TNe -> finish NotEqual left
    TLt -> finish Less left
    TGt -> finish Greater left
    TLe -> finish LessOrEqual left
    TGe -> finish GreaterOrEqual left
    _ -> pure left
  where
    finish op left = do
      void takeToken
      Binary op left <$> pAdditive

pAdditive :: Parser Expr
pAdditive = do
  first <- pTerm
  loop first
  where
    loop left = do
      token <- peekToken
      case tokenKind token of
        TPlus -> step Add left
        TMinus -> step Subtract left
        _ -> pure left
    step op left = do
      void takeToken
      right <- pTerm
      loop (Binary op left right)

pTerm :: Parser Expr
pTerm = do
  first <- pFactor
  loop first
  where
    loop left = do
      token <- peekToken
      case tokenKind token of
        TStar -> step Multiply left
        TSlash -> step Divide left
        TMod -> step Modulo left
        _ -> pure left
    step op left = do
      void takeToken
      right <- pFactor
      loop (Binary op left right)

pFactor :: Parser Expr
pFactor = do
  token <- peekToken
  case tokenKind token of
    TMinus -> do
      void takeToken
      Negate <$> pFactor
    _ -> pApplication

pApplication :: Parser Expr
pApplication = do
  tokens <- get
  case tokens of
    (Token _ _ (TName name) : Token _ _ TLParen : _) -> do
      void takeToken
      void takeToken
      Call name <$> pArguments
    _ -> pAtom

-- | The arguments of a call, up to and including the
-- closing parenthesis; the opening one is already read.
pArguments :: Parser [Expr]
pArguments = do
  token <- peekToken
  case tokenKind token of
    TRParen -> do
      void takeToken
      pure []
    _ -> do
      first <- pExpression'
      rest <- pMoreArguments
      expectToken TRParen "')'"
      pure (first : rest)
  where
    pMoreArguments = do
      token <- peekToken
      case tokenKind token of
        TComma -> do
          void takeToken
          arg <- pExpression'
          args <- pMoreArguments
          pure (arg : args)
        _ -> pure []

pAtom :: Parser Expr
pAtom = do
  token <- peekToken
  case tokenKind token of
    TInt value -> do
      void takeToken
      pure (Integer value)
    TText value -> do
      void takeToken
      pure (Text value)
    TTrue -> do
      void takeToken
      pure (Boolean True)
    TFalse -> do
      void takeToken
      pure (Boolean False)
    TNil -> do
      void takeToken
      pure Nil
    TName name -> do
      void takeToken
      pure (Name name)
    TLParen -> do
      void takeToken
      expr <- pExpression'
      expectToken TRParen "')'"
      pure expr
    _ -> parseFail token "expected an expression"
