{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the FUNDAMENTAL parser (SPEC section 3):
-- valid programs parse to the documented abstract syntax
-- (3.4), and malformed input yields errors with positions
-- (3.7).
module ParseSpec (spec) where

import Data.Text (Text)
import Fc1500.Lang
  ( BinOp (..),
    Definition (..),
    Expr (..),
    ParseError (..),
  )
import Fc1500.Parse (parseExpression, parseProgram)
import Test.Hspec (Spec, describe, it, shouldBe)

-- | The position of a parse error, or a marker when the
-- input unexpectedly parsed.
errorPosition :: Either ParseError a -> (Int, Int)
errorPosition (Left err) = (parseErrorLine err, parseErrorColumn err)
errorPosition (Right _) = (0, 0)

spec :: Spec
spec = do
  describe "parseProgram" $ do
    it "parses the empty program to no definitions" $ do
      parseProgram "" `shouldBe` Right []
      parseProgram "  \nREM only a comment\n" `shouldBe` Right []

    it "parses a LET definition" $ do
      parseProgram "LET LIMIT = 100"
        `shouldBe` Right [ValueDef "LIMIT" (Integer 100)]

    it "parses the SPEC 3.9 sample programs verbatim" $ do
      parseProgram samples
        `shouldBe` Right
          [ FunctionDef
              "FACT"
              ["N"]
              ( If
                  (Binary Equal (Name "N") (Integer 0))
                  (Integer 1)
                  ( Binary
                      Multiply
                      (Name "N")
                      (Call "FACT" [Binary Subtract (Name "N") (Integer 1)])
                  )
              ),
            FunctionDef
              "GCD"
              ["A", "B"]
              ( If
                  (Binary Equal (Name "B") (Integer 0))
                  (Name "A")
                  ( Call
                      "GCD"
                      [Name "B", Binary Modulo (Name "A") (Name "B")]
                  )
              ),
            FunctionDef
              "FIB"
              ["N"]
              ( If
                  (Binary Less (Name "N") (Integer 2))
                  (Name "N")
                  ( Binary
                      Add
                      (Call "FIB" [Binary Subtract (Name "N") (Integer 1)])
                      (Call "FIB" [Binary Subtract (Name "N") (Integer 2)])
                  )
              ),
            FunctionDef
              "BALANCE"
              ["B", "R", "P", "M"]
              ( If
                  (Binary Equal (Name "M") (Integer 0))
                  (Name "B")
                  ( Call
                      "BALANCE"
                      [ Binary
                          Subtract
                          ( Binary
                              Add
                              (Name "B")
                              ( Binary
                                  Divide
                                  (Binary Multiply (Name "B") (Name "R"))
                                  (Integer 100)
                              )
                          )
                          (Name "P"),
                        Name "R",
                        Name "P",
                        Binary Subtract (Name "M") (Integer 1)
                      ]
                  )
              )
          ]

    it "parses the SPEC 3.8 prelude verbatim" $ do
      fmap (fmap defName) (parseProgram prelude)
        `shouldBe` Right ["LENGTH", "APPEND", "REVERSE", "SUM"]

    it "is case-insensitive and canonicalizes names to uppercase" $ do
      parseProgram "def fact(n) = if n = 0 then 1 else n * fact(n - 1)"
        `shouldBe` parseProgram "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)"

    it "discards REM comments and lets expressions span lines" $ do
      parseProgram "REM a comment\nLET A = 1 REM trailing\nDEF F(X) =\n  X +\n  1"
        `shouldBe` Right
          [ ValueDef "A" (Integer 1),
            FunctionDef "F" ["X"] (Binary Add (Name "X") (Integer 1))
          ]

    it "reads REMARK as a name, not as a comment" $ do
      parseProgram "LET REMARK = 5" `shouldBe` Right [ValueDef "REMARK" (Integer 5)]

    it "parses a repeated parameter (an entry error, SPEC 3.7, not a text error)" $ do
      parseProgram "DEF F(X, X) = X"
        `shouldBe` Right [FunctionDef "F" ["X", "X"] (Name "X")]

    it "parses a definition under a built-in name (an entry error, not a text error)" $ do
      parseProgram "DEF CONS(X) = X"
        `shouldBe` Right [FunctionDef "CONS" ["X"] (Name "X")]

    it "rejects a program that does not start with LET or DEF" $ do
      errorPosition (parseProgram "FACT(5)") `shouldBe` (1, 1)

    it "rejects a keyword used as a name, at the keyword" $ do
      errorPosition (parseProgram "LET IF = 3") `shouldBe` (1, 5)

    it "rejects a DEF without parameters, at the closing parenthesis" $ do
      errorPosition (parseProgram "DEF F() = 1") `shouldBe` (1, 7)

    it "rejects a keyword used as a parameter name" $ do
      errorPosition (parseProgram "DEF F(LET) = 1") `shouldBe` (1, 7)

    it "reports an error on a later line with that line" $ do
      errorPosition (parseProgram "LET A = 1\nLET B = $\n") `shouldBe` (2, 9)

  describe "parseExpression" $ do
    it "parses literals" $ do
      parseExpression "42" `shouldBe` Right (Integer 42)
      parseExpression "TRUE" `shouldBe` Right (Boolean True)
      parseExpression "FALSE" `shouldBe` Right (Boolean False)
      parseExpression "NIL" `shouldBe` Right Nil
      parseExpression "\"A\\nB\"" `shouldBe` Right (Text "A\nB")
      parseExpression "\"\\u0041\"" `shouldBe` Right (Text "A")

    it "distinguishes a bare name from a call" $ do
      parseExpression "X" `shouldBe` Right (Name "X")
      parseExpression "X()" `shouldBe` Right (Call "X" [])
      parseExpression "CONS(1, NIL)"
        `shouldBe` Right (Call "CONS" [Integer 1, Nil])

    it "applies the precedence of SPEC 3.5" $ do
      parseExpression "1 + 2 * 3"
        `shouldBe` Right (Binary Add (Integer 1) (Binary Multiply (Integer 2) (Integer 3)))
      parseExpression "1 * 2 + 3"
        `shouldBe` Right (Binary Add (Binary Multiply (Integer 1) (Integer 2)) (Integer 3))
      parseExpression "10 - 3 - 2"
        `shouldBe` Right (Binary Subtract (Binary Subtract (Integer 10) (Integer 3)) (Integer 2))
      parseExpression "A * B MOD C"
        `shouldBe` Right (Binary Modulo (Binary Multiply (Name "A") (Name "B")) (Name "C"))
      parseExpression "-2 * 3"
        `shouldBe` Right (Binary Multiply (Negate (Integer 2)) (Integer 3))
      parseExpression "(1 + 2) * 3"
        `shouldBe` Right (Binary Multiply (Binary Add (Integer 1) (Integer 2)) (Integer 3))

    it "binds NOT looser than a comparison and tighter than AND" $ do
      parseExpression "NOT A = B"
        `shouldBe` Right (Not (Binary Equal (Name "A") (Name "B")))
      parseExpression "NOT A AND B"
        `shouldBe` Right (Binary And (Not (Name "A")) (Name "B"))
      parseExpression "A OR B AND C"
        `shouldBe` Right (Binary Or (Name "A") (Binary And (Name "B") (Name "C")))

    it "parses an IF as a call argument without parentheses" $ do
      parseExpression "F(IF A THEN 1 ELSE 2)"
        `shouldBe` Right (Call "F" [If (Name "A") (Integer 1) (Integer 2)])

    it "requires parentheses for an IF used as an operand" $ do
      errorPosition (parseExpression "1 + IF TRUE THEN 2 ELSE 3") `shouldBe` (1, 5)
      parseExpression "(IF TRUE THEN 2 ELSE 3) + 1"
        `shouldBe` Right (Binary Add (If (Boolean True) (Integer 2) (Integer 3)) (Integer 1))

    it "rejects chained comparisons" $ do
      errorPosition (parseExpression "A = B = C") `shouldBe` (1, 7)

    it "rejects a missing ELSE, at the end of the text" $ do
      errorPosition (parseExpression "IF TRUE THEN 1") `shouldBe` (1, 15)

    it "rejects an unclosed call, at the end of the text" $ do
      errorPosition (parseExpression "F(1, 2") `shouldBe` (1, 7)

    it "rejects an unterminated text literal, at its opening quote" $ do
      errorPosition (parseExpression "\"ABC") `shouldBe` (1, 1)
      errorPosition (parseProgram "LET X = \"ABC") `shouldBe` (1, 9)

    it "rejects a bad escape, at the escaped character" $ do
      errorPosition (parseExpression "\"\\Q\"") `shouldBe` (1, 3)

    it "rejects an unexpected character, at the character" $ do
      errorPosition (parseProgram "LET X = 1 $ 2") `shouldBe` (1, 11)

samples :: Text
samples =
  "DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n\
  \DEF GCD(A, B) = IF B = 0 THEN A ELSE GCD(B, A MOD B)\n\
  \DEF FIB(N) = IF N < 2 THEN N ELSE FIB(N - 1) + FIB(N - 2)\n\
  \DEF BALANCE(B, R, P, M) = IF M = 0 THEN B ELSE BALANCE(B + B * R / 100 - P, R, P, M - 1)\n"

prelude :: Text
prelude =
  "DEF LENGTH(XS) = IF XS = NIL THEN 0 ELSE 1 + LENGTH(TAIL(XS))\n\
  \DEF APPEND(XS, YS) = IF XS = NIL THEN YS ELSE CONS(HEAD(XS), APPEND(TAIL(XS), YS))\n\
  \DEF REVERSE(XS) = IF XS = NIL THEN NIL ELSE APPEND(REVERSE(TAIL(XS)), CONS(HEAD(XS), NIL))\n\
  \DEF SUM(XS) = IF XS = NIL THEN 0 ELSE HEAD(XS) + SUM(TAIL(XS))\n"

defName :: Definition -> Text
defName (ValueDef name _) = name
defName (FunctionDef name _ _) = name
