{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the SECD machine core (SPEC section 1). The
-- programs are hand-assembled instruction lists; the assembler
-- that produces them from text is issue #14.
module MachineSpec (spec) where

import Fc1500.Machine
  ( Config (..),
    Fault (..),
    Outcome (..),
    defaultConfig,
    runMachine,
  )
import Fc1500.Value (Instruction (..), Value (..))
import Test.Hspec (Spec, describe, expectationFailure, it, shouldBe)

-- | Run with the default configuration.
run :: [Instruction] -> Outcome
run = runMachine defaultConfig

-- | Run with a given configuration.
runWith :: Config -> [Instruction] -> Outcome
runWith = runMachine

-- | The value a program halts with; a fault outcome is returned
-- as a sentinel that no expectation in this suite uses, so a
-- faulting program fails its test by mismatch, not by exception.
haltedValue :: Outcome -> Value
haltedValue (Halted value _ _) = value
haltedValue (Faulted _) = VText "<faulted>"

spec :: Spec
spec = do
  describe "literals and arithmetic" $ do
    it "adds two integer literals" $ do
      haltedValue (run [Ldc (VInt 40), Ldc (VInt 2), Add, Stop])
        `shouldBe` VInt 42

    it "uses the deeper stack value as the left operand" $ do
      haltedValue (run [Ldc (VInt 10), Ldc (VInt 3), Sub, Stop])
        `shouldBe` VInt 7

    it "divides with floor semantics" $ do
      haltedValue (run [Ldc (VInt (-7)), Ldc (VInt 2), Div, Stop])
        `shouldBe` VInt (-4)

    it "compares integers" $ do
      haltedValue (run [Ldc (VInt 3), Ldc (VInt 4), Lt, Stop])
        `shouldBe` VBool True

    it "tests structural equality" $ do
      haltedValue (run [Ldc (VInt 5), Ldc (VInt 5), Eq, Stop])
        `shouldBe` VBool True

  describe "closures and application" $ do
    it "applies a closure to an argument" $ do
      -- double = \x. x + x; double 21
      let double = [Ld 0, Ld 0, Add, Rtn]
      haltedValue (run [Ldc (VInt 21), Ldf double, Ap, Stop])
        `shouldBe` VInt 42

    it "supports higher-order functions" $ do
      -- twice = \f. \x. f (f x); inc = \x. x + 1; twice inc 40
      let inc = [Ld 0, Ldc (VInt 1), Add, Rtn]
          twiceBody = [Ldf [Ld 0, Ld 1, Ap, Ld 1, Ap, Rtn], Rtn]
          program =
            [ Ldc (VInt 40),
              Ldf inc,
              Ldf twiceBody,
              Ap,
              Ap,
              Stop
            ]
      haltedValue (run program) `shouldBe` VInt 42

    it "computes factorial by recursion through DUM and RAP" $ do
      -- fact = \n. if n = 0 then 1 else n * fact (n - 1); fact 5
      let factBody =
            [ Ld 0,
              Ldc (VInt 0),
              Eq,
              Sel
                [Ldc (VInt 1), Join]
                [ Ld 0,
                  Ld 0,
                  Ldc (VInt 1),
                  Sub,
                  Ld 1,
                  Ap,
                  Mul,
                  Join
                ],
              Rtn
            ]
          program = [Dum, Ldc (VInt 5), Ldf factBody, Rap, Stop]
      haltedValue (run program) `shouldBe` VInt 120

    it "evaluates a long tail-recursive countdown" $ do
      -- loop = \n. if n = 0 then 0 else loop (n - 1); loop 1000.
      -- 1000 because each call allocates a cell and the default
      -- budget is 1300 (SPEC 1.2); collection is issue #13.
      let loopBody =
            [ Ld 0,
              Ldc (VInt 0),
              Eq,
              Sel
                [Ldc (VInt 0), Join]
                [Ld 0, Ldc (VInt 1), Sub, Ld 1, Ap, Join],
              Rtn
            ]
          program = [Dum, Ldc (VInt 1000), Ldf loopBody, Rap, Stop]
      haltedValue (run program) `shouldBe` VInt 0

  describe "pairs and lists" $ do
    it "builds a pair and projects both components" $ do
      haltedValue (run [Ldc (VInt 1), Ldc (VInt 2), Cons, Car, Stop])
        `shouldBe` VInt 2
      haltedValue (run [Ldc (VInt 1), Ldc (VInt 2), Cons, Cdr, Stop])
        `shouldBe` VInt 1

    it "sums a list with a recursive function" $ do
      -- sum = \xs. if atom xs then 0 else car xs + sum (cdr xs)
      let sumBody =
            [ Ld 0,
              Atom,
              Sel
                [Ldc (VInt 0), Join]
                [ Ld 0,
                  Cdr,
                  Ld 1,
                  Ap,
                  Ld 0,
                  Car,
                  Add,
                  Join
                ],
              Rtn
            ]
          -- Built tail first: CONS takes its head from the top
          -- of the stack, so the nil and each tail go on before
          -- the head that wraps them.
          list123 =
            [ Ldc VNil,
              Ldc (VInt 3),
              Cons,
              Ldc (VInt 2),
              Cons,
              Ldc (VInt 1),
              Cons
            ]
          program = [Dum] <> list123 <> [Ldf sumBody, Rap, Stop]
      haltedValue (run program) `shouldBe` VInt 6

  describe "budgets" $ do
    it "faults when the step budget is exhausted" $ do
      -- loop = \n. loop n; loop 0, with a step budget of 1000
      let loopBody = [Ld 0, Ld 1, Ap, Rtn]
          program = [Dum, Ldc (VInt 0), Ldf loopBody, Rap, Stop]
          config = defaultConfig {configStepBudget = Just 1000}
      case runWith config program of
        Faulted StepBudgetExhausted -> pure ()
        other -> expectationFailure ("expected StepBudgetExhausted, got " <> show other)

    it "faults when the cell budget is exhausted" $ do
      -- Three CONS cells against a budget of two.
      let oneCons = [Ldc (VInt 1), Ldc VNil, Cons]
          program = oneCons <> oneCons <> oneCons <> [Stop]
          config = defaultConfig {configCellBudget = 2}
      case runWith config program of
        Faulted CellBudgetExhausted -> pure ()
        other -> expectationFailure ("expected CellBudgetExhausted, got " <> show other)

    it "reports the steps taken and the cells allocated" $ do
      case run [Ldc (VInt 1), Ldc VNil, Cons, Stop] of
        Halted _ steps cells -> do
          steps `shouldBe` 4
          cells `shouldBe` 1
        other -> expectationFailure ("expected a halt, got " <> show other)

  describe "faults" $ do
    it "faults on division by zero" $ do
      case run [Ldc (VInt 1), Ldc (VInt 0), Div, Stop] of
        Faulted DivisionByZero -> pure ()
        other -> expectationFailure ("expected DivisionByZero, got " <> show other)

    it "faults on CAR of a non-pair" $ do
      case run [Ldc (VInt 1), Car, Stop] of
        Faulted (CarOfNonPair _) -> pure ()
        other -> expectationFailure ("expected CarOfNonPair, got " <> show other)

    it "faults on applying a non-closure" $ do
      case run [Ldc (VInt 1), Ldc (VInt 2), Ap, Stop] of
        Faulted (AppliedNonClosure _) -> pure ()
        other -> expectationFailure ("expected AppliedNonClosure, got " <> show other)

    it "faults on an out-of-range environment index" $ do
      case run [Ld 3, Stop] of
        Faulted (EnvironmentIndexOutOfRange 3) -> pure ()
        other -> expectationFailure ("expected EnvironmentIndexOutOfRange, got " <> show other)

    it "faults on a non-literal LDC constant" $ do
      case run [Ldc (VCons (VInt 1) VNil), Stop] of
        Faulted (NonLiteralConstant _) -> pure ()
        other -> expectationFailure ("expected NonLiteralConstant, got " <> show other)

    it "faults on stack underflow" $ do
      case run [Add, Stop] of
        Faulted (StackUnderflow Add) -> pure ()
        other -> expectationFailure ("expected StackUnderflow, got " <> show other)
