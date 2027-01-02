{-# LANGUAGE OverloadedStrings #-}

-- | The FUNDAMENTAL compiler (SPEC section 3): definitions
-- are held in a dictionary, and an expression compiled
-- against the dictionary is lowered to the functional
-- assembly of SPEC section 2, as machine code directly.
--
-- The calling convention (ADR 0009): the machine's AP
-- extends the environment by one value, and RAP ties
-- exactly one recursive knot, so mutual recursion goes
-- through a dictionary list. The compiled program builds
-- one list holding every definition's closure — a DEF's
-- chain of curried closures, a LET's thunk — and passes
-- that list explicitly: a definition call applies its
-- closure to the dictionary first and to its arguments
-- after, one AP per value, last argument first. Inside a
-- DEF body the parameters sit at indices 0 to k-1 and the
-- dictionary at index k; in a LET body and in the RUN
-- expression the dictionary is at index 0. A LET reference
-- applies its thunk to the dictionary, so a LET body is
-- evaluated at each use and only then (SPEC 3.6).
module Fc1500.Compile
  ( Dictionary,
    emptyDictionary,
    enterDefinition,
    compileExpression,
    CompileError (..),
  )
where

import Data.List (elemIndex)
import Data.Map.Strict (Map)
import qualified Data.Map.Strict as Map
import Data.Set (Set)
import qualified Data.Set as Set
import Data.Text (Text)
import Fc1500.Lang (Definition (..), Expr (..))
import Fc1500.Lang qualified as Lang
import Fc1500.Value (Code, Instruction (..), Value (..))

-- | The errors of SPEC 3.7 that entering a definition and
-- compiling for evaluation can find: the entry errors and
-- the dictionary errors. (Text errors are the parser's;
-- run-time failures are the machine's faults.)
data CompileError
  = -- | A definition under a built-in name (CONS, HEAD,
    -- TAIL, BEEP, SHOW or TIME), or a parameter of one of
    -- those names.
    BuiltinRedefined Text
  | -- | A DEF with a repeated parameter: the function and
    -- the parameter.
    RepeatedParameter Text Text
  | -- | A name that is not defined.
    UndefinedName Text
  | -- | A call with the wrong number of arguments: the
    -- name, the count expected and the count given.
    WrongArgumentCount Text Int Int
  | -- | A DEF name, or a built-in name, used without being
    -- applied.
    FunctionUsedAsValue Text
  | -- | A LET name, or a parameter, applied as a function.
    ValueAppliedAsFunction Text
  | -- | A cycle among LET definitions, in reference
    -- order: each name stands for the next, and the last
    -- for the first.
    CyclicDefinitions [Text]
  deriving (Eq, Show)

-- | The definitions dictionary of SPEC 3.1: the
-- definitions entered so far, by name.
newtype Dictionary = Dictionary (Map Text Definition)
  deriving (Eq, Show)

-- | The dictionary with no definitions in it. The
-- standard prelude of SPEC 3.8 is a later addition, built
-- by entering its definitions into this one.
emptyDictionary :: Dictionary
emptyDictionary = Dictionary Map.empty

builtinNames :: [Text]
builtinNames = ["CONS", "HEAD", "TAIL", "BEEP", "SHOW"]

-- | The built-in value's name (SPEC 3.6): TIME is not a
-- function but the run's clock reading.
clockName :: Text
clockName = "TIME"

-- | Every name the language reserves for a built-in, the
-- functions and the clock's value alike: none of them may
-- be defined or taken as a parameter (SPEC 3.7).
reservedNames :: [Text]
reservedNames = clockName : builtinNames

definitionName :: Definition -> Text
definitionName (ValueDef name _) = name
definitionName (FunctionDef name _ _) = name

-- | The first element of a list that occurs again later
-- in it.
firstDuplicate :: [Text] -> Maybe Text
firstDuplicate [] = Nothing
firstDuplicate (x : rest)
  | x `elem` rest = Just x
  | otherwise = firstDuplicate rest

-- | Enter a definition into the dictionary (SPEC 3.1,
-- 3.7): a definition whose name is already defined
-- replaces the previous one. Entry errors reject the
-- definition and leave the dictionary unchanged.
enterDefinition :: Dictionary -> Definition -> Either CompileError Dictionary
enterDefinition (Dictionary defs) definition
  | name `elem` reservedNames = Left (BuiltinRedefined name)
  | otherwise = case definition of
      ValueDef _ _ -> Right (Dictionary (Map.insert name definition defs))
      FunctionDef _ params _
        | Just bad <- findBuiltin params -> Left (BuiltinRedefined bad)
        | Just dup <- firstDuplicate params -> Left (RepeatedParameter name dup)
        | otherwise -> Right (Dictionary (Map.insert name definition defs))
  where
    name = definitionName definition
    findBuiltin [] = Nothing
    findBuiltin (param : rest)
      | param `elem` reservedNames = Just param
      | otherwise = findBuiltin rest

-- | Compile an expression against the dictionary (SPEC
-- 3.7): the whole program — the dictionary list built
-- first, then the expression applied to it — as one code
-- list for the machine of SPEC section 1, ending in STOP.
-- A dictionary error is reported for the expression
-- itself, and for the definitions it reaches; an error in
-- a definition the expression does not reach is not
-- reported, and that definition's slot holds a closure
-- that is never applied.
compileExpression :: Dictionary -> Expr -> Either CompileError Code
compileExpression (Dictionary defs) expr = do
  runCode <- compileExpr topContext expr
  case [err | (name, Left err) <- compiled, Set.member name reachable] of
    (err : _) -> Left err
    [] -> case detectLetCycle defs of
      Just names
        | any (`Set.member` reachable) names ->
            Left (CyclicDefinitions names)
      _ -> Right (assembleProgram compiled runCode)
  where
    slots = Map.fromList (zip (Map.keys defs) [0 ..])
    topContext = Context [] slots defs
    compiled =
      [ (name, compileDef slots defs definition)
        | (name, definition) <- Map.toAscList defs
      ]
    reachable = reachableNames defs (referencedNames expr)

-- | The program: the dictionary list built slot by slot
-- (last slot first, CONS onto NIL), then the RUN
-- expression's code as a closure applied to the list.
assembleProgram :: [(Text, Either CompileError Code)] -> Code -> Code
assembleProgram compiled runCode =
  dictCode ++ [Ldf (runCode ++ [Stop]), Ap]
  where
    dictCode =
      Ldc VNil
        : concatMap
          (\entry -> [Ldf (entryCode entry), Cons])
          (reverse compiled)
    entryCode (_, Right code) = code
    entryCode (_, Left _) = [Stop]

-- | One definition's dictionary entry code: a LET's thunk
-- body, or a DEF's curried chain of closures ending in
-- its body. Each stage but the last is LDF of the next
-- and RTN; see the module header for the convention.
compileDef ::
  Map Text Int ->
  Map Text Definition ->
  Definition ->
  Either CompileError Code
compileDef slots defs definition = case definition of
  ValueDef _ body -> do
    code <- compileExpr (Context [] slots defs) body
    pure (code ++ [Rtn])
  FunctionDef _ params body -> do
    code <- compileExpr (Context params slots defs) body
    pure (nest (code ++ [Rtn]) params)
  where
    nest base [] = base
    nest base (_ : rest) = [Ldf (nest base rest), Rtn]

-- The compilation context

-- | Where compilation stands: the parameters of the DEF
-- whose body is being compiled (empty in a LET body and
-- in the RUN expression), and the dictionary with each
-- name's slot in the dictionary list. The dictionary
-- itself sits in the environment just past the
-- parameters, at index (length of the parameters).
data Context = Context
  { contextParams :: [Text],
    contextSlots :: Map Text Int,
    contextDefs :: Map Text Definition
  }

dictIndex :: Context -> Int
dictIndex = length . contextParams

-- | The slot of a dictionary name. Callers ask only about
-- names the dictionary holds, whose slots exist by
-- construction.
slotOf :: Context -> Text -> Int
slotOf ctx name = Map.findWithDefault 0 name (contextSlots ctx)

-- | The code that pushes a dictionary entry: the
-- dictionary list, walked to the entry's slot.
fetchEntry :: Context -> Text -> Code
fetchEntry ctx name =
  [Ld (dictIndex ctx)]
    ++ replicate (slotOf ctx name) Cdr
    ++ [Car]

compileExpr :: Context -> Expr -> Either CompileError Code
compileExpr ctx expr = case expr of
  Integer value -> pure [Ldc (VInt value)]
  Text value -> pure [Ldc (VText value)]
  Boolean value -> pure [Ldc (VBool value)]
  Nil -> pure [Ldc VNil]
  Name name -> compileName ctx name
  Call name args -> compileCall ctx name args
  If condition thenBranch elseBranch -> do
    conditionCode <- compileExpr ctx condition
    thenCode <- compileExpr ctx thenBranch
    elseCode <- compileExpr ctx elseBranch
    pure
      ( conditionCode
          ++ [Sel (thenCode ++ [Join]) (elseCode ++ [Join])]
      )
  Binary op left right -> compileBinary ctx op left right
  Negate operand -> do
    code <- compileExpr ctx operand
    pure ([Ldc (VInt 0)] ++ code ++ [Sub])
  Not operand -> do
    code <- compileExpr ctx operand
    pure (code ++ [Sel [Ldc (VBool False), Join] [Ldc (VBool True), Join]])

compileName :: Context -> Text -> Either CompileError Code
compileName ctx name
  | name == clockName = pure [Time]
  | otherwise = case elemIndex name (contextParams ctx) of
      Just index -> pure [Ld index]
      Nothing -> case Map.lookup name (contextDefs ctx) of
        Just (FunctionDef {}) -> Left (FunctionUsedAsValue name)
        Just (ValueDef _ _) ->
          pure ([Ld (dictIndex ctx)] ++ fetchEntry ctx name ++ [Ap])
        Nothing
          | name `elem` builtinNames -> Left (FunctionUsedAsValue name)
          | otherwise -> Left (UndefinedName name)

compileCall :: Context -> Text -> [Expr] -> Either CompileError Code
compileCall ctx name args
  | name == clockName = Left (ValueAppliedAsFunction name)
  | name `elem` contextParams ctx = Left (ValueAppliedAsFunction name)
  | name `elem` builtinNames = compileBuiltin ctx name args
  | otherwise = case Map.lookup name (contextDefs ctx) of
      Just (FunctionDef _ params _)
        | length args /= length params ->
            Left (WrongArgumentCount name (length params) (length args))
        | otherwise -> do
            argCodes <- traverse (compileExpr ctx) args
            pure
              ( concat argCodes
                  ++ [Ld (dictIndex ctx)]
                  ++ fetchEntry ctx name
                  ++ [Ap]
                  ++ replicate (length params) Ap
              )
      Just (ValueDef _ _) -> Left (ValueAppliedAsFunction name)
      Nothing -> Left (UndefinedName name)

-- | The built-ins of SPEC 3.6 are the machine's list
-- instructions under language names. CONS pairs the
-- value on top of the stack with the value below it, so
-- its second argument is compiled — and therefore
-- evaluated — before its first (SPEC 3.6).
compileBuiltin :: Context -> Text -> [Expr] -> Either CompileError Code
compileBuiltin ctx name args = case (name, args) of
  ("CONS", [first, rest]) -> do
    restCode <- compileExpr ctx rest
    firstCode <- compileExpr ctx first
    pure (restCode ++ firstCode ++ [Cons])
  ("HEAD", [list]) -> do
    code <- compileExpr ctx list
    pure (code ++ [Car])
  ("TAIL", [list]) -> do
    code <- compileExpr ctx list
    pure (code ++ [Cdr])
  ("BEEP", [pitch, len]) -> do
    pitchCode <- compileExpr ctx pitch
    lengthCode <- compileExpr ctx len
    pure (pitchCode ++ lengthCode ++ [Beep, Ldc VNil])
  ("SHOW", [picture]) -> do
    code <- compileExpr ctx picture
    pure (code ++ [Show])
  _ -> Left (WrongArgumentCount name (builtinArity name) (length args))

builtinArity :: Text -> Int
builtinArity "CONS" = 2
builtinArity "BEEP" = 2
builtinArity _ = 1

compileBinary :: Context -> Lang.BinOp -> Expr -> Expr -> Either CompileError Code
compileBinary ctx op left right = case op of
  Lang.Add -> arith Add
  Lang.Subtract -> arith Sub
  Lang.Multiply -> arith Mul
  Lang.Divide -> arith Div
  Lang.Modulo -> arith Rem
  Lang.Equal -> arith Eq
  Lang.NotEqual -> negated Eq
  Lang.Less -> arith Lt
  Lang.Greater -> arith Gt
  Lang.LessOrEqual -> negated Gt
  Lang.GreaterOrEqual -> negated Lt
  Lang.And -> do
    leftCode <- compileExpr ctx left
    rightCode <- compileExpr ctx right
    pure (leftCode ++ rightCode ++ [Sel checkedLeft (checkedConstant False)])
  Lang.Or -> do
    leftCode <- compileExpr ctx left
    rightCode <- compileExpr ctx right
    pure (leftCode ++ rightCode ++ [Sel (checkedConstant True) checkedLeft])
  where
    arith instruction = do
      leftCode <- compileExpr ctx left
      rightCode <- compileExpr ctx right
      pure (leftCode ++ rightCode ++ [instruction])
    negated instruction = do
      code <- arith instruction
      pure
        ( code
            ++ [Sel [Ldc (VBool False), Join] [Ldc (VBool True), Join]]
        )
    -- Both operands are evaluated before the SEL: AND and
    -- OR are eager (SPEC 3.5), and IF is the only selective
    -- form. The SEL checks the right operand; the left
    -- operand is still on the stack below it, and each
    -- branch checks it with a SEL of its own, so a
    -- non-boolean operand faults on either side (SPEC 3.5).
    -- checkedLeft yields the left operand itself, checked;
    -- checkedConstant yields the constant, the left operand
    -- still checked on the way.
    checkedLeft =
      [Sel [Ldc (VBool True), Join] [Ldc (VBool False), Join], Join]
    checkedConstant value =
      [Sel [Ldc (VBool value), Join] [Ldc (VBool value), Join], Join]

-- Reachability and cycles

-- | Every name an expression mentions: bare names and
-- call heads alike.
referencedNames :: Expr -> [Text]
referencedNames expr = case expr of
  Integer _ -> []
  Text _ -> []
  Boolean _ -> []
  Nil -> []
  Name name -> [name]
  Call name args -> name : concatMap referencedNames args
  If condition thenBranch elseBranch ->
    referencedNames condition
      ++ referencedNames thenBranch
      ++ referencedNames elseBranch
  Binary _ left right -> referencedNames left ++ referencedNames right
  Negate operand -> referencedNames operand
  Not operand -> referencedNames operand

definitionBody :: Definition -> Expr
definitionBody (ValueDef _ body) = body
definitionBody (FunctionDef _ _ body) = body

-- | The names reachable from the given names by
-- following definition bodies' references.
reachableNames :: Map Text Definition -> [Text] -> Set Text
reachableNames defs = go Set.empty
  where
    go seen [] = seen
    go seen (name : rest)
      | Set.member name seen = go seen rest
      | otherwise =
          go (Set.insert name seen) (refsOf name ++ rest)
    refsOf name = case Map.lookup name defs of
      Just definition -> referencedNames (definitionBody definition)
      Nothing -> []

-- | The first cycle among LET definitions, if any, in
-- reference order (see 'CyclicDefinitions'). A LET body
-- is written against the whole dictionary (SPEC 3.6), so
-- the graph's edges are a LET body's references to other
-- LET names.
detectLetCycle :: Map Text Definition -> Maybe [Text]
detectLetCycle defs = search (Map.keys graph) Map.empty
  where
    graph =
      Map.fromList
        [ ( name,
            [ other
              | other <- referencedNames body,
                isLet other
            ]
          )
          | (name, ValueDef _ body) <- Map.toAscList defs
        ]
    isLet name = case Map.lookup name defs of
      Just (ValueDef _ _) -> True
      _ -> False
    search [] _ = Nothing
    search (name : rest) marks = case visit name [] marks of
      Left names -> Just names
      Right marks' -> search rest marks'
    visit node path marks = case Map.lookup node marks of
      Just Done -> Right marks
      Just Visiting ->
        Left (node : reverse (takeWhile (/= node) path))
      Nothing -> do
        marks' <-
          visitAll
            (Map.findWithDefault [] node graph)
            (node : path)
            (Map.insert node Visiting marks)
        pure (Map.insert node Done marks')
    visitAll [] _ marks = Right marks
    visitAll (next : rest) path marks = do
      marks' <- visit next path marks
      visitAll rest path marks'

-- | DFS marks for cycle detection.
data Mark = Visiting | Done
  deriving (Eq)
