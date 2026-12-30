-- | The machine heap (SPEC 1.2, ADR 0006): a finite map from
-- addresses to cells. A cell is a pair, a closure or one link
-- of an environment chain. This module is the heap as a store,
-- plus the two operations that read a value's structure back
-- out of it: structural equality and the readback. Collection
-- lives in "Fc1500.Machine", next to the registers that are
-- its roots.
module Fc1500.Heap
  ( Heap,
    Cell (..),
    emptyHeap,
    heapSize,
    fetchCell,
    allocCell,
    updateCell,
    valuesEqual,
    ReadValue (..),
    readBack,
  )
where

import Data.IntMap.Strict (IntMap)
import qualified Data.IntMap.Strict as IntMap
import Data.Set (Set)
import qualified Data.Set as Set
import Data.Text (Text)
import Fc1500.Value (Addr (..), Code, Env (..), Value (..))

-- | One heap cell.
data Cell
  = -- | A pair cell: the head and the tail.
    ConsCell Value Value
  | -- | A closure cell: code over the environment it was
    -- created in.
    ClosureCell Code Env
  | -- | An environment cell: one value and the rest of the
    -- environment chain.
    EnvCell Value Env
  deriving (Eq, Show)

-- | The heap: its cells by address, and the next free address.
data Heap = Heap
  { heapCells :: IntMap Cell,
    heapNextFree :: Int
  }
  deriving (Eq, Show)

-- | The empty heap.
emptyHeap :: Heap
emptyHeap = Heap {heapCells = IntMap.empty, heapNextFree = 0}

-- | The number of cells the heap holds.
heapSize :: Heap -> Int
heapSize heap = IntMap.size (heapCells heap)

-- | The cell at an address, if the heap holds one.
fetchCell :: Addr -> Heap -> Maybe Cell
fetchCell (Addr raw) heap = IntMap.lookup raw (heapCells heap)

-- | Allocate a cell at the next free address.
allocCell :: Cell -> Heap -> (Addr, Heap)
allocCell cell heap =
  ( Addr (heapNextFree heap),
    heap
      { heapCells = IntMap.insert (heapNextFree heap) cell (heapCells heap),
        heapNextFree = heapNextFree heap + 1
      }
  )

-- | Replace the cell at an address. The machine's only cell
-- write outside allocation is RAP's knot-tying patch (SPEC
-- 1.5), which goes through here.
updateCell :: Addr -> Cell -> Heap -> Heap
updateCell (Addr raw) cell heap =
  heap {heapCells = IntMap.insert raw cell (heapCells heap)}

-- | Structural equality of two values (SPEC 1.5): the graphs
-- reachable from the two values are compared, not their
-- addresses. The comparison is coinductive — a pair of cells
-- already being compared is taken as equal — so the cyclic
-- environment graph of a recursive closure terminates.
valuesEqual :: Heap -> Value -> Value -> Bool
valuesEqual heap = goValues Set.empty
  where
    goValues :: Set (Addr, Addr) -> Value -> Value -> Bool
    goValues seen a b =
      case (a, b) of
        (VInt x, VInt y) -> x == y
        (VBool x, VBool y) -> x == y
        (VText x, VText y) -> x == y
        (VNil, VNil) -> True
        (VDummy, VDummy) -> True
        (VPair x, VPair y) -> goCells seen x y
        (VClosure x, VClosure y) -> goCells seen x y
        _ -> False

    goCells :: Set (Addr, Addr) -> Addr -> Addr -> Bool
    goCells seen x y
      | Set.member (x, y) seen = True
      | otherwise =
          case (fetchCell x heap, fetchCell y heap) of
            (Just cellX, Just cellY) ->
              goCell (Set.insert (x, y) seen) cellX cellY
            _ -> False

    goCell :: Set (Addr, Addr) -> Cell -> Cell -> Bool
    goCell seen cellX cellY =
      case (cellX, cellY) of
        (ConsCell headX tailX, ConsCell headY tailY) ->
          goValues seen headX headY && goValues seen tailX tailY
        (ClosureCell codeX envX, ClosureCell codeY envY) ->
          codeX == codeY && goEnvs seen envX envY
        (EnvCell valueX restX, EnvCell valueY restY) ->
          goValues seen valueX valueY && goEnvs seen restX restY
        _ -> False

    goEnvs :: Set (Addr, Addr) -> Env -> Env -> Bool
    goEnvs seen envX envY =
      case (envX, envY) of
        (EmptyEnv, EmptyEnv) -> True
        (EnvAt x, EnvAt y) -> goCells seen x y
        _ -> False

-- | A value rendered as a tree against a heap, for display and
-- for tests (ADR 0006). Closures and the dummy are opaque: a
-- closure's environment may be cyclic, so it has no tree form.
data ReadValue
  = RInt Integer
  | RBool Bool
  | RText Text
  | RNil
  | RPair ReadValue ReadValue
  | RClosure
  | RDummy
  | -- | A reference whose cell is not a pair cell in this
    -- heap. Machine runs never produce one; it exists so the
    -- readback is total.
    RDangling
  deriving (Eq, Show)

-- | Render a value as a tree against a heap. Pair cells form a
-- directed acyclic graph — a pair cell's components existed
-- before it, so they point only to older cells — and the
-- recursion terminates on every heap the machine builds.
readBack :: Heap -> Value -> ReadValue
readBack heap value =
  case value of
    VInt number -> RInt number
    VBool flag -> RBool flag
    VText text -> RText text
    VNil -> RNil
    VDummy -> RDummy
    VClosure _ -> RClosure
    VPair addr ->
      case fetchCell addr heap of
        Just (ConsCell headValue tailValue) ->
          RPair (readBack heap headValue) (readBack heap tailValue)
        _ -> RDangling
