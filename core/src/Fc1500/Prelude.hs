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
  \DEF SUM(XS) = IF XS = NIL THEN 0 ELSE HEAD(XS) + SUM(TAIL(XS))\n"

-- | The dictionary a session starts from: the prelude's
-- definitions entered into the empty dictionary. The
-- source above is a fixed text in this module, and the
-- test suite pins both that it parses to the four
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
