{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the standard prelude (SPEC 3.8): its source
-- is the text the specification prints, and its
-- definitions work end to end on the machine.
module PreludeSpec (spec) where

import Data.Text (Text)
import qualified Data.Text as Text
import Fc1500.Compile
  ( Dictionary,
    compileExpression,
    enterDefinition,
  )
import Fc1500.Heap (ReadValue (..), readBack)
import Fc1500.Lang (BinOp (..), Definition (..), Expr (..))
import Fc1500.Machine (Outcome (..), defaultConfig, runMachine)
import Fc1500.Parse (parseExpression, parseProgram)
import Fc1500.Prelude (preludeDictionary, preludeSource)
import Test.Hspec (Spec, describe, it, shouldBe)

-- | Enter one definition text into a dictionary; a
-- failure here fails the test outright.
mustEnter :: Dictionary -> Text -> Dictionary
mustEnter dict source = case parseProgram source of
  Right [definition] -> case enterDefinition dict definition of
    Right dict' -> dict'
    Left err -> error ("mustEnter: entry failed: " ++ show err)
  other -> error ("mustEnter: expected one definition, got " ++ show other)

-- | Compile and run an expression against a dictionary;
-- the result is the halted value read back, or a
-- description of what went wrong instead.
eval :: Dictionary -> Text -> Either String ReadValue
eval dict source = case parseExpression source of
  Left err -> Left ("parse error: " ++ show err)
  Right expr -> case compileExpression dict expr of
    Left err -> Left ("compile error: " ++ show err)
    Right code -> case runMachine defaultConfig code of
      Halted value _ _ heap _ -> Right (readBack heap value)
      Faulted fault -> Left ("machine fault: " ++ show fault)

listOf :: [Integer] -> Text
listOf [] = "NIL"
listOf (x : rest) =
  "CONS(" <> Text.pack (show x) <> ", " <> listOf rest <> ")"

spec :: Spec
spec = do
  describe "preludeSource" $ do
    it "is the text SPEC 3.8 prints, parsing to its four definitions" $ do
      parseProgram preludeSource
        `shouldBe` Right
          [ FunctionDef
              "LENGTH"
              ["XS"]
              ( If
                  (Binary Equal (Name "XS") Nil)
                  (Integer 0)
                  ( Binary
                      Add
                      (Integer 1)
                      (Call "LENGTH" [Call "TAIL" [Name "XS"]])
                  )
              ),
            FunctionDef
              "APPEND"
              ["XS", "YS"]
              ( If
                  (Binary Equal (Name "XS") Nil)
                  (Name "YS")
                  ( Call
                      "CONS"
                      [ Call "HEAD" [Name "XS"],
                        Call "APPEND" [Call "TAIL" [Name "XS"], Name "YS"]
                      ]
                  )
              ),
            FunctionDef
              "REVERSE"
              ["XS"]
              ( If
                  (Binary Equal (Name "XS") Nil)
                  Nil
                  ( Call
                      "APPEND"
                      [ Call "REVERSE" [Call "TAIL" [Name "XS"]],
                        Call "CONS" [Call "HEAD" [Name "XS"], Nil]
                      ]
                  )
              ),
            FunctionDef
              "SUM"
              ["XS"]
              ( If
                  (Binary Equal (Name "XS") Nil)
                  (Integer 0)
                  ( Binary
                      Add
                      (Call "HEAD" [Name "XS"])
                      (Call "SUM" [Call "TAIL" [Name "XS"]])
                  )
              )
          ]

  describe "preludeDictionary" $ do
    it "counts, appends, reverses and sums lists" $ do
      eval preludeDictionary ("LENGTH(" <> listOf [1, 2, 3] <> ")")
        `shouldBe` Right (RInt 3)
      eval preludeDictionary "LENGTH(NIL)" `shouldBe` Right (RInt 0)
      eval
        preludeDictionary
        ("APPEND(" <> listOf [1, 2] <> ", " <> listOf [3] <> ")")
        `shouldBe` Right (RPair (RInt 1) (RPair (RInt 2) (RPair (RInt 3) RNil)))
      eval preludeDictionary ("REVERSE(" <> listOf [1, 2, 3] <> ")")
        `shouldBe` Right (RPair (RInt 3) (RPair (RInt 2) (RPair (RInt 1) RNil)))

    it "runs the SPEC 3.9 prelude sample" $ do
      eval preludeDictionary ("SUM(" <> listOf [1, 2, 3] <> ")")
        `shouldBe` Right (RInt 6)
      eval preludeDictionary "SUM(NIL)" `shouldBe` Right (RInt 0)

    it "is replaced by a user definition of the same name (SPEC 3.8)" $ do
      let dict = mustEnter preludeDictionary "DEF SUM(XS) = 99\n"
      eval dict "SUM(NIL)" `shouldBe` Right (RInt 99)
      eval dict ("LENGTH(" <> listOf [1, 2] <> ")") `shouldBe` Right (RInt 2)

    it "sits under user definitions entered after it" $ do
      let dict =
            mustEnter
              preludeDictionary
              "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n"
      eval dict "FACT(5)" `shouldBe` Right (RInt 120)
      eval dict ("SUM(" <> listOf [1, 2, 3] <> ")") `shouldBe` Right (RInt 6)
