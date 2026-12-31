{-# LANGUAGE OverloadedStrings #-}

-- | The core of the FLAT FC-1500 functional pocket computer.
--
-- The package holds the reduction machine (SECD lineage,
-- "Fc1500.Machine" over the values and instructions of
-- "Fc1500.Value"), and will hold the functional assembler and
-- disassembler and the FUNDAMENTAL compiler, all as pure functions
-- over explicit data types. The web shell in @web/@ is the
-- imperative shell around this core.
module Fc1500
  ( machineName,
  )
where

import Data.Text (Text)

-- | The name of the machine this core emulates, as printed on
-- the device.
machineName :: Text
machineName = "FLAT FC-1500"
