{-# LANGUAGE OverloadedStrings #-}

-- | The standard prelude of SPEC 3.8: definitions
-- written in FUNDAMENTAL itself, present in the
-- dictionary before any user definition is entered.
module Fc1500.Prelude
  ( preludeSource,
    preludeDictionary,
  )
where

import Data.Text (Text)
import Fc1500.Compile
  ( Dictionary,
    emptyDictionary,
    enterDefinition,
  )
import Fc1500.Lang (Definition)
import Fc1500.Parse (parseProgram)

-- | The prelude's source text, verbatim from SPEC 3.8.
preludeSource :: Text
preludeSource =
  "DEF LENGTH(XS) = IF XS = NIL THEN 0 ELSE 1 + LENGTH(TAIL(XS))\n\
  \DEF APPEND(XS, YS) = IF XS = NIL THEN YS ELSE CONS(HEAD(XS), APPEND(TAIL(XS), YS))\n\
  \DEF REVERSE(XS) = IF XS = NIL THEN NIL ELSE APPEND(REVERSE(TAIL(XS)), CONS(HEAD(XS), NIL))\n\
  \DEF SUM(XS) = IF XS = NIL THEN 0 ELSE HEAD(XS) + SUM(TAIL(XS))\n\
  \DEF POW2(N) = IF N <= 0 THEN 1 ELSE 2 * POW2(N - 1)\n\
  \DEF ROWS(X, Y, R) = IF R = 7 THEN NIL ELSE CONS(IF R = Y THEN POW2(X) ELSE 0, ROWS(X, Y, R + 1))\n\
  \DEF DOT(X, Y) = IF (X < 0) OR (X > 155) OR (Y < 0) OR (Y > 6) THEN ROWS(0, 7, 0) ELSE ROWS(X, Y, 0)\n\
  \DEF BITOR(A, B) = IF A = 0 THEN B ELSE IF B = 0 THEN A ELSE BITOR(A / 2, B / 2) * 2 + (A MOD 2) + (B MOD 2) - (A MOD 2) * (B MOD 2)\n\
  \DEF OVER(P, Q) = IF P = NIL THEN Q ELSE CONS(BITOR(HEAD(P), HEAD(Q)), OVER(TAIL(P), TAIL(Q)))\n\
  \DEF ROWAT(P, N) = IF N = 0 THEN HEAD(P) ELSE ROWAT(TAIL(P), N - 1)\n\
  \DEF LIT(P, X, Y) = IF (X < 0) OR (X > 155) OR (Y < 0) OR (Y > 6) THEN FALSE ELSE (ROWAT(P, Y) / POW2(X)) MOD 2 = 1\n\
  \LET BLANK = CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, NIL)))))))\n"

-- | The dictionary a session starts from: the prelude's
-- definitions entered into the empty dictionary. The
-- source above is a fixed text in this module, and the
-- test suite pins both that it parses to the twelve
-- definitions of SPEC 3.8 and that they run as specified;
-- the fallbacks below, which keep the dictionary as it
-- was, are unreachable while those tests pass.
preludeDictionary :: Dictionary
preludeDictionary = foldl enter emptyDictionary definitions
  where
    definitions = case parseProgram preludeSource of
      Right parsed -> parsed
      Left _ -> []
    enter :: Dictionary -> Definition -> Dictionary
    enter dict definition = case enterDefinition dict definition of
      Right dict' -> dict'
      Left _ -> dict
