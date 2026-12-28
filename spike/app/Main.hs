{-# LANGUAGE JavaScriptFFI #-}

-- | Spike entry point: prove that the real Haskell core, compiled
-- with GHC's JavaScript backend, runs in a browser.
--
-- The program takes the machine name from the fc1500-core library,
-- computes a value in Haskell (10! = 3628800), and writes the
-- result into the page's @#core-status@ element through the
-- JavaScript FFI. If that text appears, the whole chain works:
-- core library, cross compilation, and execution in the browser.
module Main (main) where

import Data.Text qualified as Text
import Fc1500 (machineName)
import GHC.JS.Prim (JSVal, toJSString)

-- | Set the text of the page's @#core-status@ element. In GHC's
-- JavaScript backend the import string is an expression denoting
-- a function, which the generated code applies to the arguments;
-- it is not a template with @$1@ placeholders (that was the old
-- GHCJS convention).
foreign import javascript unsafe "((x) => { document.getElementById('core-status').textContent = x; })"
  setCoreStatus :: JSVal -> IO ()

-- | A value only Haskell computes here: the browser displays it,
-- so a correct page proves the compiled core actually ran.
factorial :: Int -> Int
factorial n = product [1 .. n]

main :: IO ()
main = do
  let message =
        Text.unpack machineName
          <> " core online: 10! = "
          <> show (factorial 10)
  setCoreStatus (toJSString message)
