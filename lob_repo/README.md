# C++20 Zero-Allocation Limit Order Book & Matching Engine

A single-threaded, header-only, institutional-grade Limit Order Book and Matching Engine written in strict C++20 (`-std=c++20 -O3 -march=native -Wall -Wextra -Werror`).

Designed for deterministic tail latency, zero heap allocations on the hot path, cache-line locality, and strict price-time (FIFO) priority.

---

## System Architecture & Memory Layout

```
                          HierarchicalBitmap<65536>  (~8.3 KB / side, L1D-resident)
  +-------------------------------------------------------------------------------+
  | L0 Root  (1 x uint64_t)  : [ ... | b1 | b0 ]   --> countl_zero / countr_zero  |
  |            |                                                                  |
  |            v                                                                  |
  | L1 Summary (16 x uint64_t): 1 bit per L2 word                                 |
  |            |                                                                  |
  |            v                                                                  |
  | L2 Leaf (1024 x uint64_t) : 1 bit per discrete integer PriceTick              |
  +-------------------------------------+-----------------------------------------+
                                        | tick_idx (O(1) hardware discovery)
                                        v
                   PriceLevel[65536]  (32 bytes / level, 2 per cache line)
  +-------------------------------------------------------------------------------+
  | head* | tail* | total_volume (uint64_t) | order_count (uint32_t) | reserved   |
  +---+---------------------------------------------------------------------------+
      |
      v  Intrusive FIFO Doubly Linked List (strict price-time priority)
  +-------------------+      +-------------------+      +-------------------+
  | OrderNode (64 B)  |<---->| OrderNode (64 B)  |<---->| OrderNode (64 B)  |
  | alignas(64)       |      | alignas(64)       |      | alignas(64)       |
  +-------------------+      +-------------------+      +-------------------+
           ^                          ^                          ^
           | pool_idx                 | pool_idx                 | pool_idx
  +-------------------------------------------------------------------------------+
  | ObjectPool<OrderNode, MaxOrders>  (contiguous alignas(64) slot storage)       |
  | Intrusive free-list index stack + lazy bump cursor (0 new/malloc hot path)    |
  +-------------------------------------------------------------------------------+
           ^
           | O(1) lookup via Fibonacci hash + backward-shift deletion (no tombstones)
  +-------------------------------------------------------------------------------+
  | FlatOrderMap<CapacityPow2>  (OrderId -> uint32_t pool_idx, load <= 0.5)       |
  +-------------------------------------------------------------------------------+
```

### Integer-Only Book State (Zero Floating-Point Drift)
- `PriceTick = int64_t`
- `Quantity  = uint64_t`
- `OrderId   = uint64_t`
- `Timestamp = uint64_t` (monotonic sequence counter)
- All matching, resting balances, volume accounting, and `spread()` execute exclusively on integer types. Read-only analytics (`microprice_ticks()`, `order_book_imbalance()`) use 128-bit intermediate integer arithmetic (`__int128` where supported) before converting to `double`.

---

## Algorithmic Complexity

| Operation | Average Complexity | Worst Case | Key Mechanism |
|---|---|---|---|
| **Add Order (passive)** | O(1) | O(1) | Pool pop + flat hash insert + DLL tail push + bitmap set |
| **Match (per fill)** | O(1) | O(1) per resting order | Head pop + bitmap reset + pool push |
| **Cancel Order** | O(1) | O(1) expected | Flat hash map lookup + DLL unlink + bitmap clear |
| **Modify (size down, same price)** | O(1) | O(1) | In-place quantity decrement, preserves FIFO queue priority |
| **Modify (size up / price change)** | O(1) + match | O(1) + fills | Unlink + re-insert at tail (resets FIFO priority) |
| **Best Bid / Best Ask** | O(1) | O(1) | Cached register index; 3-instruction `lzcnt`/`tzcnt` on empty |
| **Order Book Imbalance (depth k)** | O(k) | O(k) | Bitmap `prev_set` / `next_set` skips empty ticks |
| **Queue Position (`OrderId`)** | O(q) | O(q) | Walks level DLL ahead of target (`q` = orders ahead) |

---

## Design Trade-offs

Why intrusive lists + pool allocation + hierarchical bitmaps outperform `std::map` + `std::list`:

1. **Zero Heap Allocations & No Allocator Jitter**: `std::map` and `std::list` call `malloc`/`free` per node and price level. Under high-frequency bursts, allocator lock contention and freelist fragmentation dominate p99/p99.9 latency. `ObjectPool<OrderNode, Capacity>` uses pre-allocated contiguous `alignas(64)` storage with an intrusive free-list index stack and lazy bump initialization.
2. **Cache-Line Locality**: Each `OrderNode` is asserted to be **exactly 64 bytes** (`alignas(64)`), eliminating cache-line splits. Each `PriceLevel` is **32 bytes** (two levels per cache line). The entire 65,536-tick `HierarchicalBitmap` occupies ~8.3 KB per side, remaining permanently resident in L1D cache.
3. **Tombstone-Free Flat Hash Map**: Standard `std::unordered_map` allocates linked-list buckets per key. `FlatOrderMap` uses open addressing, Fibonacci multiplicative hashing, linear probing, and **backward-shift deletion**, preventing probe-chain degradation under 85%+ cancel churn.
4. **Hardware-Accelerated Best Level Discovery**: Replacing red-black tree rebalancing (`O(log P)`) with 3-level 64-bit bitmasks (`std::countl_zero` / `std::countr_zero`) converts empty-level transitions into branch-minimal bit scans.
5. **Compile-Time Static Dispatch**: `EventListener` is a C++20 concept with `NullEventListener` as the default—eliminating vtable indirection and allowing the optimizer to erase callback overhead completely.
6. **Bounded Tick Range Trade-off**: Fixed tick range `[MinTick, MinTick + NumTicks - 1]` trades unbounded price generality for constant-time arrays and bitmaps. For equity/FX/crypto instruments with wide price horizons, rebase `MinTick` per session or increase `NumTicks` up to `262,144`.

---

## Build & Run

```bash
cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j
ctest --test-dir build --output-on-failure
./build/bench_lob
```

Direct `g++` compilation without CMake:

```bash
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude tests/test_lob.cpp -o test_lob && ./test_lob
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude tests/fuzz_differential.cpp -o fuzz_differential && ./fuzz_differential
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude benchmarks/bench_lob.cpp -o bench_lob && ./bench_lob
```

---

## Benchmark Results (Template)

Paste your local machine's `./build/bench_lob` output below:

```text
CPU / Compiler : <e.g., AMD EPYC 9654 / GCC 13.2 -O3 -march=native>
Operations     : 500000
Uninstrumented : <X.X> M ops/sec (<XX.X> ns/op avg)
Latency (ns)   : p50=<XX>  p90=<XX>  p99=<XX>  p99.9=<XXX>
Latency (cyc)  : p50=<XX>  p90=<XX>  p99=<XX>  p99.9=<XXX>
```

---

## Repository Layout

```text
lob/
├── CMakeLists.txt
├── README.md
├── include/
│   └── lob/
│       ├── types.hpp
│       ├── object_pool.hpp
│       ├── flat_order_map.hpp
│       ├── price_bitmap.hpp
│       ├── event_listener.hpp
│       └── order_book.hpp
├── tests/
│   ├── test_lob.cpp
│   └── fuzz_differential.cpp
└── benchmarks/
    └── bench_lob.cpp
```
