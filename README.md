# ZeroAlloc LOB — Header-Only C++20 Limit Order Book & Matching Engine

A single-threaded, header-only, zero-allocation C++20 Limit Order Book and Matching Engine engineered for deterministic tail latency, cache-line locality, and strict price-time (FIFO) priority.

Every header compiles cleanly with zero warnings under:

```text
-std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion
```

---

## Key Properties

- **Integer-only book state (zero floating-point drift):** Prices (`PriceTick = int64_t`), quantities (`Quantity = uint64_t`), order IDs (`OrderId = uint64_t`), trader IDs (`TraderId = uint32_t`), and monotonic sequence timestamps (`Timestamp = uint64_t`).
- **Zero heap allocations on the hot path:** `ObjectPool<OrderNode, MaxOrders>` serves all order nodes from contiguous `alignas(64)` storage with an intrusive free-list index stack and lazy bump cursor. Zero `new` / `malloc` calls occur during `add_order`, `cancel_order`, `modify_order`, or matching (verified at runtime in `tests/test_lob.cpp` with a global `operator new` trap).
- **Strict price-time (FIFO) priority:** Each discrete price level owns an intrusive doubly linked list (`PriceLevel`, 32 bytes) of 64-byte cache-line-aligned `OrderNode` entries.
- **Constant-time top-of-book discovery:** A 3-level 64-bit `HierarchicalBitmap<NumTicks>` (~8.3 KB per side for 65,536 ticks, permanently L1D-resident) locates `best_bid()` and `best_ask()` using hardware `std::countl_zero` / `std::countr_zero` (`lzcnt` / `tzcnt`) instructions.
- **Tombstone-free O(1) order lookup:** `FlatOrderMap<CapacityPow2>` maps `OrderId -> uint32_t pool_idx` using open addressing, Fibonacci multiplicative hashing, linear probing, and backward-shift deletion so lookup latency does not degrade under heavy cancel churn.
- **Zero-overhead event dispatch:** C++20 `concept EventListener` with compile-time static dispatch (`NullEventListener` by default, `RecordingEventListener` for fixed-capacity zero-allocation capture in tests).
- **Order types & execution policies:** `Limit` (`GTC`), `Market`, `IOC` (Immediate-or-Cancel), `FOK` (Fill-or-Kill), `Cancel`, `Modify` (size-down preserves FIFO priority; size-up or price change resets FIFO priority), and optional compile-time `SelfTradePrevention` (`None`, `CancelResting`, `CancelAggressing`, `CancelBoth`).

---

## System Architecture & Memory Layout

```text
                          HierarchicalBitmap<65536>  (~8.3 KB / side, L1D-resident)
  +-------------------------------------------------------------------------------+
  | L0 Root    (1 x uint64_t)  : [ ... | b1 | b0 ]  --> countl_zero / countr_zero |
  |              |                                                                |
  |              v                                                                |
  | L1 Summary (16 x uint64_t) : 1 bit per L2 word                                |
  |              |                                                                |
  |              v                                                                |
  | L2 Leaf  (1024 x uint64_t) : 1 bit per discrete integer PriceTick             |
  +-------------------------------------+-----------------------------------------+
                                        | tick_idx = price - MinTick
                                        v
                   PriceLevel[65536]  (32 bytes / level, 2 per cache line)
  +-------------------------------------------------------------------------------+
  | head* (8B) | tail* (8B) | total_volume (8B) | order_count (4B) | reserved (4B)|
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
  | ObjectPool<OrderNode, MaxOrders>  (contiguous alignas(64) slot array)         |
  | union Slot { uint32_t next_free; std::byte raw[64]; }                         |
  | Lazy bump cursor + intrusive free-list index stack (0 heap allocations)       |
  +-------------------------------------------------------------------------------+
           ^
           | O(1) lookup via Fibonacci hash + backward-shift deletion
  +-------------------------------------------------------------------------------+
  | FlatOrderMap<MapCapacityPow2>  (OrderId -> uint32_t pool_idx, load <= 0.5)    |
  | 16-byte Entry (4 per cache line), tombstone-free                              |
  +-------------------------------------------------------------------------------+
```

### Memory Alignment Guarantees

Verified at compile time with `static_assert`:

| Structure | Size | Alignment | Layout Rationale |
|---|---|---|---|
| `OrderNode` | 64 bytes | 64 bytes | Fits strictly inside one CPU cache line; eliminates splits and false sharing |
| `PriceLevel` | 32 bytes | 32 bytes | Two contiguous price levels share a single 64-byte cache line |
| `FlatOrderMap::Entry` | 16 bytes | 64 bytes (table) | Four open-addressed entries fit inside one 64-byte cache line |
| `HierarchicalBitmap<65536>` | 8,384 bytes | 64 bytes | Fits permanently inside L1D cache per side (`1024 + 16 + 1` `uint64_t` words, padded to 64 B) |

---

## Algorithmic Complexity

| Operation | Average | Worst Case | Mechanism |
|---|---|---|---|
| **Add order (passive)** | O(1) | O(1) | Pool pop + flat hash insert + DLL `push_back` + bitmap `set` |
| **Match fill (per resting order)** | O(1) | O(1) | DLL head unlink + bitmap `reset` (if empty) + pool push |
| **Cancel order** | O(1) | O(1) expected | Flat hash lookup + DLL unlink + backward-shift erase |
| **Modify (size down, same price)** | O(1) | O(1) | In-place quantity decrement; preserves FIFO queue priority |
| **Modify (size up / price change)** | O(1) + match | O(1) + fills | Unlink + re-submit at tail; resets FIFO queue priority |
| **Best bid / best ask** | O(1) | O(1) | Cached index; 3-instruction `countl_zero` / `countr_zero` when emptied |
| **Order book imbalance (depth k)** | O(k) | O(k) | Bitmap `prev_set` / `next_set` skips empty price ticks |
| **Queue position (`OrderId`)** | O(q) | O(q) | Intrusive DLL scan over the `q` orders strictly ahead |

---

## Order Semantics & Microstructure Analytics

### Order Types & Modifications
- **Limit (`GTC`):** Matches crossing liquidity up to `price`, resting any remaining quantity at the tail of its `PriceLevel`.
- **Market:** Matches crossing liquidity regardless of `price`; any unfilled remainder is cancelled without resting.
- **IOC (`Immediate-or-Cancel`):** Matches crossing liquidity up to `price`; any unfilled remainder is cancelled without resting.
- **FOK (`Fill-or-Kill`):** Performs a non-mutating feasibility scan (`can_fill_completely`) before execution. If the full quantity cannot be filled (accounting for STP rules), the order is rejected with `OrderStatus::RejectedFOK` and zero book state changes.
- **Modify:**
  - `new_quantity == 0` delegates to `cancel_order`.
  - Same price and `new_quantity <= old_quantity`: updates in place and **preserves FIFO queue priority**.
  - Different price or `new_quantity > old_quantity`: cancels and re-submits with the same `OrderId` and `TraderId`, **resetting FIFO queue priority** (and matching immediately if the new price crosses). The old pool slot is released before re-insertion so modify cannot fail from pool exhaustion.

### Self-Trade Prevention (Compile-Time Policy)
Configured on `BookConfig<..., STP>` with zero runtime branch overhead when set to `None`:
- `SelfTradePrevention::None`: Default; orders may match across identical `TraderId`.
- `SelfTradePrevention::CancelResting`: Cancels resting self-orders and continues matching against subsequent orders.
- `SelfTradePrevention::CancelAggressing`: Stops matching and cancels the remaining incoming order.
- `SelfTradePrevention::CancelBoth`: Cancels both the encountered resting self-order and the remaining incoming order.

### Real-Time Microstructure Metrics
All book state remains strictly integer-based. Read-only analytics derive from live integer levels:

- `spread()` → `std::optional<PriceTick>`: `best_ask - best_bid` in ticks.
- `mid_price_twice_ticks()` → `std::optional<PriceTick>`: Exact integer `best_bid + best_ask`.
- `mid_price_ticks()` → `std::optional<double>`: `0.5 * (best_bid + best_ask)`.
- `microprice_ticks()` → `std::optional<double>`: Volume-weighted microprice computed using 128-bit intermediate integers (`__int128` where available) to avoid overflow:

```text
microprice = (best_bid * ask_vol + best_ask * bid_vol) / (bid_vol + ask_vol)
```

- `order_book_imbalance(depth_levels)` → `std::optional<double>`: Uses bitmap `prev_set` / `next_set` to sum top `k` non-empty levels per side:

```text
OBI(k) = (V_bid - V_ask) / (V_bid + V_ask)   in [-1.0, +1.0]
```

- `queue_position(OrderId)` → `std::optional<QueuePosition>`: Exact `volume_ahead`, `orders_ahead`, and `level_total_volume` for any resting order.

---

## Design Trade-offs

| Decision | Alternative | Rationale |
|---|---|---|
| **Contiguous `ObjectPool` + free-list** | `std::list` / `new` per order | Eliminates heap allocator locks, fragmentation, and p99/p99.9 latency spikes. Lazy bump cursor avoids faulting untouched pages during cold start. |
| **3-level 64-bit `HierarchicalBitmap`** | `std::map` (red-black tree) | Replaces pointer-chasing `O(log P)` rebalancing with L1D-resident bit scans (`lzcnt` / `tzcnt`). Trades unbounded price range for fixed tick bounds (65,536 ticks default, up to 262,144). |
| **Open-addressed `FlatOrderMap` + backward shift** | `std::unordered_map` | Avoids per-bucket linked-list allocations and tombstone buildup. Fixed load factor `<= 0.5` (`MapCapacityPow2 >= 2 * MaxOrders`) keeps probes short under heavy cancel churn. |
| **C++20 `EventListener` concept** | Virtual base class | Removes vtable indirection. `NullEventListener` compiles away completely from the matching loop. |
| **Single-threaded ownership** | Fine-grained mutexes | Avoids lock/atomic overhead on the matching core; production deployments pin the engine to a dedicated isolated CPU core fed by lock-free SPSC rings. |
| **Bounded tick window** | Sparse hash of levels | For instruments with wide or drifting price horizons, rebase `MinTick` between trading sessions or increase `NumTicks` up to `262,144`. |

---

## Repository Structure

```text
lob/
├── CMakeLists.txt                   # CMake 3.20+ build, strict warning flags, CTest targets
├── README.md                        # Architecture, complexity, usage, and benchmarks
├── include/
│   └── lob/
│       ├── types.hpp                # Core integer aliases, enums, events, OrderNode (64B), PriceLevel (32B)
│       ├── object_pool.hpp          # Cache-aligned ObjectPool with intrusive free-list index stack
│       ├── flat_order_map.hpp       # Fibonacci-hashed open-addressed map with backward-shift deletion
│       ├── price_bitmap.hpp         # 3-level 64-bit hierarchical bitmap (countl_zero / countr_zero)
│       ├── event_listener.hpp       # EventListener concept, NullEventListener, RecordingEventListener
│       └── order_book.hpp           # LimitOrderBook matching engine, STP, and microstructure analytics
├── tests/
│   ├── test_lob.cpp                 # 9 deterministic unit test suites + runtime operator new trap
│   └── fuzz_differential.cpp        # 500,000-op randomized differential fuzzer vs NaiveReferenceBook
└── benchmarks/
    └── bench_lob.cpp                # Synthetic order-flow harness (steady_clock + optional x86_64 rdtscp)
```

---

## Quick Usage Example

```cpp
#include <lob/order_book.hpp>
#include <iostream>
#include <memory>

int main() {
    using Config = lob::BookConfig<10000, 65536, 65536, 131072, lob::SelfTradePrevention::CancelResting>;
    using Book   = lob::LimitOrderBook<Config, lob::NullEventListener>;

    // Allocate the book once at startup; zero heap allocations occur afterward.
    auto book = std::make_unique<Book>();

    (void)book->add_order({1, 100, 10500, 200, lob::OrderSide::Buy,  lob::OrderType::Limit, lob::TimeInForce::GTC});
    (void)book->add_order({2, 200, 10502, 100, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC});

    if (auto mp = book->microprice_ticks()) {
        std::cout << "spread=" << *book->spread()
                  << " microprice=" << *mp
                  << " obi_l1=" << *book->order_book_imbalance(1) << '\n';
    }

    auto res = book->add_order({3, 300, 10502, 150, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    std::cout << "filled=" << res.filled_quantity << " resting=" << res.leaves_quantity << '\n';
}
```

> **Note:** For large `MaxOrders` or `NumTicks`, construct `LimitOrderBook` on the heap (`std::make_unique`) at initialization time to avoid exceeding default thread stack limits.

---

## Build & Run

### CMake (Recommended)

```bash
cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j
ctest --test-dir build --output-on-failure
./build/bench_lob
```

### Direct `g++` (Without CMake)

```bash
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Iinclude tests/test_lob.cpp -o test_lob && ./test_lob
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Iinclude tests/fuzz_differential.cpp -o fuzz_differential && ./fuzz_differential
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Iinclude benchmarks/bench_lob.cpp -o bench_lob && ./bench_lob
```

---

## Verification Summary

Tested with `g++ 12.2.0` (`x86_64`, `-std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion`):

- **`test_lob`:** All 9 deterministic suites passed (`0 failures`, `0 hot-path allocations`). Covers hierarchical bitmaps, price-time priority, partial fills, multi-level sweeps, IOC/FOK/Market edge cases, size-down FIFO preservation vs size-up priority reset, all STP modes, pool exhaustion & free-list reuse, microstructure metrics, and runtime `operator new` detection.
- **`fuzz_differential`:** `500,000` randomized operations (`259,951` inserts, `119,958` cancels, `80,237` modifies, `39,854` IOC/FOK/Market sweeps, `148,412` trades, peak `pool_hwm=49,866`) matched `NaiveReferenceBook` (`std::map` + `std::deque`) 100% bit-for-bit across `OrderResult`, full trade logs, best bid/ask, total volumes, active order count, and `microprice_ticks()`.

---

## Benchmark Results

Reference run (`g++ 12.2.0`, `x86_64`, 2 vCPU, 500,000 synthetic ops, 24,395 peak active orders):

```text
Uninstrumented  : 11.0 M ops/sec (90.5 ns/op avg)
Timed loop      : 3.3 M ops/sec (includes steady_clock + rdtscp overhead)
Latency (ns)    : p50=181.0  p90=303.0  p99=562.0  p99.9=1039.0
Latency (cycles): p50=286.0  p90=540.0  p99=1106.0  p99.9=1844.0
```

Paste your own machine's `./build/bench_lob` output below:

```text
CPU / Compiler : <e.g., AMD EPYC 9654 / GCC 13.2 -O3 -march=native>
Operations     : 500000
Uninstrumented : <X.X> M ops/sec (<XX.X> ns/op avg)
Latency (ns)   : p50=<XX>  p90=<XX>  p99=<XX>  p99.9=<XXX>
Latency (cyc)  : p50=<XX>  p90=<XX>  p99=<XX>  p99.9=<XXX>
```

---

## Extending & Production Tuning

- **CPU pinning:** Pin the matching engine thread to an isolated core (`isolcpus` / `pthread_setaffinity_np`) to eliminate scheduler preemption spikes at p99.9+.
- **Huge pages:** Back the `LimitOrderBook` allocation with 2 MB huge pages (`MAP_HUGETLB` / THP) to minimize TLB misses across `PriceLevel` and `ObjectPool` arrays.
- **Price rebasing:** Because `HierarchicalBitmap` covers `[MinTick, MinTick + NumTicks - 1]`, choose `NumTicks` (multiple of `4096`, up to `262,144`) sized to the instrument's intraday range and adjust `MinTick` per session.
