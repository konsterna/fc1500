{-# LANGUAGE OverloadedStrings #-}

module Main (main) where

import AsmSpec qualified
import CompileSpec qualified
import DisplaySpec qualified
import Fc1500 (machineName)
import InspectSpec qualified
import MachineSpec qualified
import ParseSpec qualified
import PlotSpec qualified
import PreludeSpec qualified
import SamplesSpec qualified
import SessionSpec qualified
import Test.Hspec (describe, hspec, it, shouldBe)
import TutorialSpec qualified
import VectorSpec qualified
import VectorsSpec qualified

main :: IO ()
main =
  hspec $ do
    describe "Fc1500" $ do
      it "names the machine the core emulates" $ do
        machineName `shouldBe` "FLAT FC-1500"
    MachineSpec.spec
    AsmSpec.spec
    CompileSpec.spec
    ParseSpec.spec
    PreludeSpec.spec
    SamplesSpec.spec
    DisplaySpec.spec
    SessionSpec.spec
    TutorialSpec.spec
    PlotSpec.spec
    InspectSpec.spec
    VectorSpec.spec
    VectorsSpec.spec
