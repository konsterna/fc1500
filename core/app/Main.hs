{-# LANGUAGE OverloadedStrings #-}

-- | The conformance vector runner (SPEC 6.3): assembles and
-- runs the vectors named on the command line — files, or
-- directories contributing every @.vector@ file in them — and
-- reports one line per vector and a summary. The exit status
-- is zero when every vector passes, one when a vector fails,
-- and two when a file is not a vector at all (SPEC 6.3), or
-- for a usage error.
module Main (main) where

import qualified Data.ByteString as ByteString
import Data.List (sort)
import Data.Text (Text)
import qualified Data.Text as Text
import qualified Data.Text.Encoding as Encoding
import qualified Data.Text.IO as TextIO
import Fc1500.Vector
  ( CheckFailure (..),
    Vector (..),
    checkVector,
    parseVector,
  )
import System.Directory
  ( doesDirectoryExist,
    doesFileExist,
    listDirectory,
  )
import System.Environment (getArgs)
import System.Exit (ExitCode (..), exitSuccess, exitWith)
import System.FilePath (takeExtension, (</>))
import System.IO (stderr)

main :: IO ()
main = do
  args <- getArgs
  case args of
    [] -> do
      TextIO.hPutStrLn
        stderr
        "usage: fc1500-vectors <vector-file-or-directory> [...]"
      exitWith (ExitFailure 2)
    _ -> do
      targets <- concat <$> mapM collectTargets args
      results <- mapM runTarget targets
      let failures =
            length (filter (/= Passed) results)
      TextIO.putStrLn
        ( Text.pack (show (length results))
            <> " vectors, "
            <> Text.pack (show failures)
            <> " failures"
        )
      if NotAVector `elem` results
        then exitWith (ExitFailure 2)
        else
          if failures == 0
            then exitSuccess
            else exitWith (ExitFailure 1)

-- | One command-line target: a vector file to run, or a
-- problem to report.
data Target
  = VectorFile FilePath
  | TargetProblem Text

-- | Expand one command-line argument into its targets: a
-- directory contributes every @.vector@ file in it, in name
-- order; a file contributes itself; anything else is a
-- problem.
collectTargets :: FilePath -> IO [Target]
collectTargets path = do
  isDirectory <- doesDirectoryExist path
  if isDirectory
    then do
      entries <- listDirectory path
      let files =
            sort
              [ path </> entry
                | entry <- entries,
                  takeExtension entry == ".vector"
              ]
      pure (map VectorFile files)
    else do
      isFile <- doesFileExist path
      if isFile
        then pure [VectorFile path]
        else pure [TargetProblem ("no such file or directory: " <> Text.pack path)]

-- | How one target ended: a pass, a failed vector, or a
-- file that is not a vector at all (SPEC 6.3).
data TargetResult = Passed | Failed | NotAVector
  deriving (Eq)

-- | Run one target, print its line, and return how it ended.
runTarget :: Target -> IO TargetResult
runTarget target =
  case target of
    TargetProblem problem -> do
      TextIO.putStrLn ("ERROR " <> problem)
      pure Failed
    VectorFile path -> do
      bytes <- ByteString.readFile path
      case Encoding.decodeUtf8' bytes of
        Left _ -> do
          TextIO.putStrLn
            ("ERROR " <> Text.pack path <> ": not valid UTF-8")
          pure NotAVector
        Right text ->
          case parseVector text of
            Left err -> do
              TextIO.putStrLn
                ( "ERROR "
                    <> Text.pack path
                    <> ": "
                    <> Text.pack (show err)
                )
              pure NotAVector
            Right vector ->
              case checkVector vector of
                Nothing -> do
                  TextIO.putStrLn ("PASS " <> vectorName vector)
                  pure Passed
                Just failure -> do
                  TextIO.putStrLn
                    ( "FAIL "
                        <> vectorName vector
                        <> ": "
                        <> describeFailure failure
                    )
                  pure Failed

-- | One line describing how a run disagreed with its vector.
describeFailure :: CheckFailure -> Text
describeFailure failure =
  case failure of
    AssemblyFailed err ->
      "the program does not assemble: " <> Text.pack (show err)
    ExpectedHaltGotFault fault ->
      "expected a halt, got the fault " <> Text.pack (show fault)
    ExpectedFaultGotHalt name value ->
      "expected the fault "
        <> name
        <> ", halted with "
        <> Text.pack (show value)
    WrongFaultName name fault ->
      "expected the fault "
        <> name
        <> ", got "
        <> Text.pack (show fault)
    WrongValue expected actual ->
      "expected the value "
        <> Text.pack (show expected)
        <> ", got "
        <> Text.pack (show actual)
    WrongSteps expected actual ->
      "expected "
        <> Text.pack (show expected)
        <> " steps, got "
        <> Text.pack (show actual)
    WrongCells expected actual ->
      "expected "
        <> Text.pack (show expected)
        <> " cells, got "
        <> Text.pack (show actual)
    WrongSounds expected actual ->
      "expected the sounds "
        <> Text.pack (show expected)
        <> ", got "
        <> Text.pack (show actual)
    WrongPicture expected actual ->
      "expected the picture "
        <> Text.pack (show expected)
        <> ", got "
        <> Text.pack (show actual)
    NotCanonical ->
      "the program text is not its canonical disassembly"
