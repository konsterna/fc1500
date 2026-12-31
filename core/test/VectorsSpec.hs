{-# LANGUAGE OverloadedStrings #-}

-- | The bundled conformance vector set (SPEC section 6),
-- checked as part of the test suite: every @.vector@ file in
-- the package's @conformance/@ directory must pass. The
-- command-line runner of SPEC 6.3 runs the same set.
module VectorsSpec (spec) where

import qualified Data.Text.IO as TextIO
import Fc1500.Vector (checkVector, parseVector)
import System.Directory (listDirectory)
import System.FilePath (takeExtension, (</>))
import Test.Hspec
  ( Spec,
    describe,
    expectationFailure,
    it,
    runIO,
  )

spec :: Spec
spec = do
  files <- runIO vectorFiles
  describe "conformance vectors" $
    mapM_ checkFile files
  where
    vectorFiles = do
      entries <- listDirectory "conformance"
      pure
        [ "conformance" </> entry
          | entry <- entries,
            takeExtension entry == ".vector"
        ]
    checkFile path =
      it path $ do
        text <- TextIO.readFile path
        case parseVector text of
          Left err ->
            expectationFailure ("parse failed: " <> show err)
          Right vector ->
            case checkVector vector of
              Nothing -> pure ()
              Just failure ->
                expectationFailure ("check failed: " <> show failure)
