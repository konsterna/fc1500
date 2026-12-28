{-# LANGUAGE OverloadedStrings #-}

-- | The core of the FLAT FC-1500 functional pocket computer.
--
-- This package will hold the reduction machine (SECD lineage), the
-- functional assembler and disassembler, and the FOUNDATION
-- compiler, all as pure functions over explicit data types. The
-- web shell in @web/@ is the imperative shell around this core.
--
-- Nothing is implemented yet: this module exists so the package,
-- its build flags and its test suite are in place before the
-- machine lands. It demonstrates the shape later modules follow:
-- a header that says what the module is, and values with types
-- that say what they mean.
module Fc1500
  ( machineName,
  )
where

import Data.Text (Text)

-- | The name of the machine this core emulates, as printed on the
-- device. Later modules expose the machine itself; the name is the
-- one value that is already fixed by the specification.
machineName :: Text
machineName = "FLAT FC-1500"
