import cmakeContent from '../../lob_repo/CMakeLists.txt?raw';
import readmeContent from '../../lob_repo/README.md?raw';
import typesHpp from '../../lob_repo/include/lob/types.hpp?raw';
import objectPoolHpp from '../../lob_repo/include/lob/object_pool.hpp?raw';
import flatOrderMapHpp from '../../lob_repo/include/lob/flat_order_map.hpp?raw';
import priceBitmapHpp from '../../lob_repo/include/lob/price_bitmap.hpp?raw';
import eventListenerHpp from '../../lob_repo/include/lob/event_listener.hpp?raw';
import orderBookHpp from '../../lob_repo/include/lob/order_book.hpp?raw';
import testLobCpp from '../../lob_repo/tests/test_lob.cpp?raw';
import fuzzDifferentialCpp from '../../lob_repo/tests/fuzz_differential.cpp?raw';
import benchLobCpp from '../../lob_repo/benchmarks/bench_lob.cpp?raw';

export interface RepoFile {
  path: string;
  zipPath: string;
  group: 'Header Library' | 'Verification' | 'Build & Docs';
  summary: string;
  content: string;
}

export const REPO_FILES: RepoFile[] = [
  {
    path: 'include/lob/types.hpp',
    zipPath: 'lob/include/lob/types.hpp',
    group: 'Header Library',
    summary: 'Integer ticks, enums, events, 64-byte OrderNode, and 32-byte intrusive PriceLevel.',
    content: typesHpp,
  },
  {
    path: 'include/lob/object_pool.hpp',
    zipPath: 'lob/include/lob/object_pool.hpp',
    group: 'Header Library',
    summary: 'Cache-aligned ObjectPool with intrusive free-list index stack and lazy bump cursor.',
    content: objectPoolHpp,
  },
  {
    path: 'include/lob/flat_order_map.hpp',
    zipPath: 'lob/include/lob/flat_order_map.hpp',
    group: 'Header Library',
    summary: 'Open-addressed flat hash map with Fibonacci hashing and backward-shift deletion.',
    content: flatOrderMapHpp,
  },
  {
    path: 'include/lob/price_bitmap.hpp',
    zipPath: 'lob/include/lob/price_bitmap.hpp',
    group: 'Header Library',
    summary: '3-level 64-bit hierarchical bitmap (L0/L1/L2) using countl_zero and countr_zero.',
    content: priceBitmapHpp,
  },
  {
    path: 'include/lob/event_listener.hpp',
    zipPath: 'lob/include/lob/event_listener.hpp',
    group: 'Header Library',
    summary: 'Zero-overhead EventListener concept, NullEventListener, and RecordingEventListener.',
    content: eventListenerHpp,
  },
  {
    path: 'include/lob/order_book.hpp',
    zipPath: 'lob/include/lob/order_book.hpp',
    group: 'Header Library',
    summary: 'Core LimitOrderBook, matching engine, STP, and real-time microstructure analytics.',
    content: orderBookHpp,
  },
  {
    path: 'tests/test_lob.cpp',
    zipPath: 'lob/tests/test_lob.cpp',
    group: 'Verification',
    summary: '9 deterministic unit test suites plus runtime operator new zero-allocation trap.',
    content: testLobCpp,
  },
  {
    path: 'tests/fuzz_differential.cpp',
    zipPath: 'lob/tests/fuzz_differential.cpp',
    group: 'Verification',
    summary: '500,000-op randomized differential fuzzer against std::map + std::deque oracle.',
    content: fuzzDifferentialCpp,
  },
  {
    path: 'benchmarks/bench_lob.cpp',
    zipPath: 'lob/benchmarks/bench_lob.cpp',
    group: 'Verification',
    summary: 'Synthetic order-flow harness measuring throughput and p50/p90/p99/p99.9 latency.',
    content: benchLobCpp,
  },
  {
    path: 'CMakeLists.txt',
    zipPath: 'lob/CMakeLists.txt',
    group: 'Build & Docs',
    summary: 'CMake 3.20+ configuration with C++20 strict warnings and Release optimization flags.',
    content: cmakeContent,
  },
  {
    path: 'README.md',
    zipPath: 'lob/README.md',
    group: 'Build & Docs',
    summary: 'Architecture diagram, complexity matrix, trade-offs, and build instructions.',
    content: readmeContent,
  },
];

export const VERIFIED_RESULTS = {
  compiler: 'g++ 12.2.0 (Debian 12) · x86_64 · 2 vCPU',
  flags: '-std=c++20 -O3 -march=native -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion',
  unitOutput: `[PASS] All 9 deterministic LOB unit test suites passed (0 failures, 0 hot-path allocs).`,
  fuzzOutput: `[PASS] Differential Fuzz Test: 500000 ops matched 100% bit-for-bit!
       inserts=259951 cancels=119958 modifies=80237 sweeps=39854 total_trades=148412 pool_hwm=49866`,
  benchOutput: `=== Header-Only C++20 Limit Order Book Benchmark ===
Operations      : 500000 (add=235198, cancel=209709, modify=50072, sweep=5021)
Trades executed : 58474 (cancel/trade ratio: 3.6x)
Uninstrumented  : 11.0 M ops/sec (90.5 ns/op avg)
Timed loop      : 3.3 M ops/sec (includes clock overhead)
Latency (ns)    : p50=181.0  p90=303.0  p99=562.0  p99.9=1039.0  max=3215470.0
Latency (cycles): p50=286.0  p90=540.0  p99=1106.0  p99.9=1844.0
Pool HWM        : 24395 / 131072  (final active: 24347)
Sink checksum   : 13243246`,
  percentiles: [
    { label: 'p50', ns: 181.0, cycles: 286 },
    { label: 'p90', ns: 303.0, cycles: 540 },
    { label: 'p99', ns: 562.0, cycles: 1106 },
    { label: 'p99.9', ns: 1039.0, cycles: 1844 },
  ],
};

export const COMPLEXITY_ROWS = [
  { operation: 'Add order (passive)', avg: 'O(1)', worst: 'O(1)', mechanism: 'Pool pop + flat map insert + DLL push_back + bitmap set' },
  { operation: 'Match fill (per resting order)', avg: 'O(1)', worst: 'O(1)', mechanism: 'DLL head unlink + bitmap reset + pool push' },
  { operation: 'Cancel order', avg: 'O(1)', worst: 'O(1) expected', mechanism: 'Fibonacci hash lookup + DLL unlink + backward-shift erase' },
  { operation: 'Modify (size down, same tick)', avg: 'O(1)', worst: 'O(1)', mechanism: 'In-place decrement; preserves FIFO queue priority' },
  { operation: 'Modify (size up / price change)', avg: 'O(1) + match', worst: 'O(1) + fills', mechanism: 'Unlink + re-submit at tail; resets FIFO priority' },
  { operation: 'Best bid / best ask', avg: 'O(1)', worst: 'O(1)', mechanism: 'Cached register index; 3-op lzcnt/tzcnt on level empty' },
  { operation: 'Order book imbalance (depth k)', avg: 'O(k)', worst: 'O(k)', mechanism: 'Bitmap prev_set / next_set skips empty ticks' },
  { operation: 'Queue position (OrderId)', avg: 'O(q)', worst: 'O(q)', mechanism: 'Intrusive DLL traversal ahead of target node' },
];
