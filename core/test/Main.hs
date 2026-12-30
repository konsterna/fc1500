{-# LANGUAGE OverloadedStrings #-}

module Main (main) where

import AsmSpec qualified
import Fc1500 (machineName)
import MachineSpec qualified
import Test.Hspec (describe, hspec, it, shouldBe)

main :: IO ()
main =
  hspec $ do
    describe "Fc1500" $ do
      it "names the machine the core emulates" $ do
        machineName `shouldBe` "FLAT FC-1500"
    MachineSpec.spec
    AsmSpec.spec
