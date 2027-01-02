{-# LANGUAGE OverloadedStrings #-}

-- | Tests for the SECD machine core (SPEC section 1). The
-- programs are hand-assembled instruction lists; the assembler
-- that produces them from text is issue #14.
module MachineSpec (spec) where

import Fc1500.Heap (ReadValue (..), readBack)
import Fc1500.Machine
  ( Config (..),
    Fault (..),
    Outcome (..),
    SoundEvent (..),
    defaultConfig,
    runMachine,
  )
import Fc1500.Value (Addr (..), Instruction (..), Value (..))
import Test.Hspec (Spec, describe, expectationFailure, it, shouldBe)

-- | Run with the default configuration.
run :: [Instruction] -> Outcome
run = runMachine defaultConfig

-- | Run with a given configuration.
runWith :: Config -> [Instruction] -> Outcome
runWith = runMachine

-- | The code that builds a list of integers: NIL, then a
-- CONS per element, tail first.
listCode :: [Integer] -> [Instruction]
listCode values =
  Ldc VNil : concatMap (\value -> [Ldc (VInt value), Cons]) (reverse values)

-- | The value a program halts with; a fault outcome is returned
-- as a sentinel that no expectation in this suite uses, so a
-- faulting program fails its test by mismatch, not by exception.
haltedValue :: Outcome -> Value
haltedValue (Halted value _ _ _ _ _) = value
haltedValue (Faulted _) = VText "<faulted>"

-- | waste = \state. if car state = 0 then 0 else
-- waste (car state - 1, cons (car state) (cdr state)).
-- It builds a list of the length given in the state pair's head
-- and returns 0; once it has returned, every cell it allocated
-- is unreachable. Inside waste the environment is
-- [state, waste, ...]: index 0 is the state, index 1 the
-- recursive closure; any further entries belong to the caller.
wasteBody :: [Instruction]
wasteBody =
  [ Ld 0,
    Car,
    Ldc (VInt 0),
    Eq,
    Sel
      [Ldc (VInt 0), Join]
      [ Ld 0,
        Cdr,
        Ld 0,
        Car,
        Cons,
        Ld 0,
        Car,
        Ldc (VInt 1),
        Sub,
        Cons,
        Ld 1,
        Ap,
        Join
      ],
    Rtn
  ]

-- | Call waste with a list length, as a statement inside a body
-- whose environment is [n, self]: the result (always 0) is left
-- on the stack. The DUM for waste's own recursion stays on the
-- environment after the call, so the caller's own indices shift
-- by one for the rest of the body: n is at index 1 and self at
-- index 2 after this sequence.
wasteCall :: Int -> [Instruction]
wasteCall listLength =
  [ Dum,
    Ldc VNil,
    Ldc (VInt (toInteger listLength)),
    Cons,
    Ldf wasteBody,
    Rap
  ]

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

    it "takes the remainder of floor division" $ do
      haltedValue (run [Ldc (VInt (-7)), Ldc (VInt 2), Rem, Stop])
        `shouldBe` VInt 1
      haltedValue (run [Ldc (VInt 7), Ldc (VInt (-2)), Rem, Stop])
        `shouldBe` VInt (-1)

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
      -- Each open call's environment stays reachable from the
      -- dump, so the live cells grow by one per call against the
      -- default budget of 1300 (SPEC 1.2, 1.5).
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

    it "halts by running off the end with the step budget exactly spent" $ do
      -- One instruction against a budget of one: the LDC spends
      -- the budget, and running off the end of the control list
      -- executes no instruction, so it is not the budget's to
      -- fault (SPEC 1.4).
      let program = [Ldc (VInt 7)]
          config = defaultConfig {configStepBudget = Just 1}
      case runWith config program of
        Halted value steps _ _ _ _ -> do
          value `shouldBe` VInt 7
          steps `shouldBe` 1
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "counts allocated cells, including ones no value reaches" $ do
      -- The applied body builds a pair and returns 7 without it:
      -- at the halt none of the run's three cells - the closure,
      -- the call's environment cell and the pair - is reachable,
      -- no collection has run, and the reported count includes
      -- all three (SPEC 1.4).
      let body = [Ldc (VInt 5), Ldc (VInt 6), Cons, Ldc (VInt 7), Rtn]
          program = [Ldc (VInt 0), Ldf body, Ap, Stop]
      case run program of
        Halted value steps cells _ _ _ -> do
          value `shouldBe` VInt 7
          steps `shouldBe` 9
          cells `shouldBe` 3
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "faults when the cell budget is exhausted" $ do
      -- Three CONS cells against a budget of two.
      let oneCons = [Ldc (VInt 1), Ldc VNil, Cons]
          program = oneCons <> oneCons <> oneCons <> [Stop]
          config = defaultConfig {configCellBudget = 2}
      case runWith config program of
        Faulted CellBudgetExhausted -> pure ()
        other -> expectationFailure ("expected CellBudgetExhausted, got " <> show other)

    it "reports the steps taken and the cells in use" $ do
      case run [Ldc (VInt 1), Ldc VNil, Cons, Stop] of
        Halted _ steps cells _ _ _ -> do
          steps `shouldBe` 4
          cells `shouldBe` 1
        other -> expectationFailure ("expected a halt, got " <> show other)

  describe "garbage collection" $ do
    it "collects garbage under allocation pressure and continues" $ do
      -- loop = \n. if n = 0 then 0 else waste 20 + loop (n - 1);
      -- loop 40. Each waste call allocates some sixty cells that
      -- are unreachable once it returns, so the run allocates
      -- well over 2000 cells against the default budget of 1300
      -- and only collection lets it finish (SPEC 1.5). After the
      -- waste call the dummy it pushed is still on the
      -- environment, so n is at index 1 and loop at index 2.
      let loopBody =
            [ Ld 0,
              Ldc (VInt 0),
              Eq,
              Sel
                [Ldc (VInt 0), Join]
                ( wasteCall 20
                    <> [ Ld 1,
                         Ldc (VInt 1),
                         Sub,
                         Ld 2,
                         Ap,
                         Add,
                         Join
                       ]
                ),
              Rtn
            ]
          program = [Dum, Ldc (VInt 40), Ldf loopBody, Rap, Stop]
      haltedValue (run program) `shouldBe` VInt 0

    it "keeps the recursive knot alive across collections" $ do
      -- fact = \n. if n = 0 then 1 else n * fact (n - 1), with a
      -- waste 10 call at every level; fact 8 against a budget of
      -- 200. The run allocates more than the budget while the
      -- recursive closure's environment cycle is live the whole
      -- time, so collection must copy the cycle, not break it.
      let factBody =
            [ Ld 0,
              Ldc (VInt 0),
              Eq,
              Sel
                [Ldc (VInt 1), Join]
                ( [Ld 0]
                    <> wasteCall 10
                    <> [ Ld 1,
                         Ldc (VInt 1),
                         Sub,
                         Ld 2,
                         Ap,
                         Add,
                         Mul,
                         Join
                       ]
                ),
              Rtn
            ]
          program = [Dum, Ldc (VInt 8), Ldf factBody, Rap, Stop]
          config = defaultConfig {configCellBudget = 200}
      haltedValue (runWith config program) `shouldBe` VInt 40320

    it "still faults when the live cells alone fill the heap" $ do
      -- Two thousand pairs, all still on the stack and so all
      -- reachable: collection cannot free any of them.
      let oneCons = [Ldc (VInt 1), Ldc VNil, Cons]
          program = concat (replicate 2000 oneCons) <> [Stop]
      case run program of
        Faulted CellBudgetExhausted -> pure ()
        other -> expectationFailure ("expected CellBudgetExhausted, got " <> show other)

    it "compares separately built lists as equal" $ do
      -- EQ is structural (SPEC 1.5): two lists built by separate
      -- CONS runs are equal though they share no cell.
      let list12 = [Ldc VNil, Ldc (VInt 2), Cons, Ldc (VInt 1), Cons]
      haltedValue (run (list12 <> list12 <> [Eq, Stop]))
        `shouldBe` VBool True

    it "reads a halted pair back as a tree" $ do
      -- The list [1, 2, 3], built tail first as in the sum test.
      -- A halted pair is a heap reference; the readback renders
      -- it against the final heap (ADR 0006).
      let list123 =
            [ Ldc VNil,
              Ldc (VInt 3),
              Cons,
              Ldc (VInt 2),
              Cons,
              Ldc (VInt 1),
              Cons
            ]
      case run (list123 <> [Stop]) of
        Halted value _ _ heap _ _ ->
          readBack heap value
            `shouldBe` RPair (RInt 1) (RPair (RInt 2) (RPair (RInt 3) RNil))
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
      case run [Ldc (VPair (Addr 0)), Stop] of
        Faulted (NonLiteralConstant _) -> pure ()
        other -> expectationFailure ("expected NonLiteralConstant, got " <> show other)

    it "faults on stack underflow" $ do
      case run [Add, Stop] of
        Faulted (StackUnderflow Add) -> pure ()
        other -> expectationFailure ("expected StackUnderflow, got " <> show other)

  describe "TIME" $ do
    it "pushes the run's clock reading" $ do
      haltedValue (runWith (defaultConfig {configClock = 45296}) [Time, Stop])
        `shouldBe` VInt 45296

    it "pushes zero under the default configuration" $ do
      haltedValue (run [Time, Stop]) `shouldBe` VInt 0

    it "gives the same reading throughout a run" $ do
      haltedValue (runWith (defaultConfig {configClock = 100}) [Time, Time, Eq, Stop])
        `shouldBe` VBool True

    it "counts one step and no cells" $ do
      case runWith (defaultConfig {configClock = 7}) [Time, Stop] of
        Halted _ steps cells _ _ _ -> (steps, cells) `shouldBe` (2, 0)
        other -> expectationFailure ("expected a halt, got " <> show other)

  describe "BEEP" $ do
    it "records a sound event and pushes nothing" $ do
      case run [Ldc (VInt 440), Ldc (VInt 250), Beep, Ldc VNil, Stop] of
        Halted value steps cells _ sounds _ -> do
          value `shouldBe` VNil
          (steps, cells) `shouldBe` (5, 0)
          sounds `shouldBe` [SoundEvent 440 250]
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "records events in the order they execute" $ do
      case run [Ldc (VInt 440), Ldc (VInt 250), Beep, Ldc (VInt 880), Ldc (VInt 500), Beep, Ldc VNil, Stop] of
        Halted _ _ _ _ sounds _ ->
          sounds `shouldBe` [SoundEvent 440 250, SoundEvent 880 500]
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "faults on a non-integer operand, naming the offending value" $ do
      case run [Ldc (VBool True), Ldc (VInt 250), Beep, Stop] of
        Faulted (NotAnInteger Beep (VBool True)) -> pure ()
        other -> expectationFailure ("expected NotAnInteger, got " <> show other)
      case run [Ldc (VInt 440), Ldc (VBool True), Beep, Stop] of
        Faulted (NotAnInteger Beep (VBool True)) -> pure ()
        other -> expectationFailure ("expected NotAnInteger, got " <> show other)

    it "faults on stack underflow" $ do
      case run [Ldc (VInt 440), Beep, Stop] of
        Faulted (StackUnderflow Beep) -> pure ()
        other -> expectationFailure ("expected StackUnderflow, got " <> show other)

  describe "SHOW" $ do
    it "records the picture and leaves the value on the stack" $ do
      case run (listCode [1, 0, 0, 0, 0, 0, 0] ++ [Show, Stop]) of
        Halted _ steps cells _ _ picture -> do
          (steps, cells) `shouldBe` (17, 7)
          picture `shouldBe` Just [1, 0, 0, 0, 0, 0, 0]
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "reports no picture when the run was shown none" $ do
      case run [Ldc (VInt 1), Stop] of
        Halted _ _ _ _ _ picture -> picture `shouldBe` Nothing
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "keeps the last picture the run was shown" $ do
      case run (listCode [1, 0, 0, 0, 0, 0, 0] ++ [Show] ++ listCode [2, 0, 0, 0, 0, 0, 0] ++ [Show, Stop]) of
        Halted _ _ _ _ _ picture -> picture `shouldBe` Just [2, 0, 0, 0, 0, 0, 0]
        other -> expectationFailure ("expected a halt, got " <> show other)

    it "faults on a value that is not a picture" $ do
      case run [Ldc (VInt 5), Show, Stop] of
        Faulted (NotAPicture (VInt 5)) -> pure ()
        other -> expectationFailure ("expected NotAPicture, got " <> show other)
      case run (listCode [1, 2, 3] ++ [Show, Stop]) of
        Faulted (NotAPicture _) -> pure ()
        other -> expectationFailure ("expected NotAPicture, got " <> show other)

    it "faults on stack underflow" $ do
      case run [Show, Stop] of
        Faulted (StackUnderflow Show) -> pure ()
        other -> expectationFailure ("expected StackUnderflow, got " <> show other)
