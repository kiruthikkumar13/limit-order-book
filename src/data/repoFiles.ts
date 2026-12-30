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
  group: 'Headers' | 'Tests & Bench' | 'Build';
  content: string;
}

export const REPO_FILES: RepoFile[] = [
  { path: 'include/lob/types.hpp', zipPath: 'lob/include/lob/types.hpp', group: 'Headers', content: typesHpp },
  { path: 'include/lob/object_pool.hpp', zipPath: 'lob/include/lob/object_pool.hpp', group: 'Headers', content: objectPoolHpp },
  { path: 'include/lob/flat_order_map.hpp', zipPath: 'lob/include/lob/flat_order_map.hpp', group: 'Headers', content: flatOrderMapHpp },
  { path: 'include/lob/price_bitmap.hpp', zipPath: 'lob/include/lob/price_bitmap.hpp', group: 'Headers', content: priceBitmapHpp },
  { path: 'include/lob/event_listener.hpp', zipPath: 'lob/include/lob/event_listener.hpp', group: 'Headers', content: eventListenerHpp },
  { path: 'include/lob/order_book.hpp', zipPath: 'lob/include/lob/order_book.hpp', group: 'Headers', content: orderBookHpp },
  { path: 'tests/test_lob.cpp', zipPath: 'lob/tests/test_lob.cpp', group: 'Tests & Bench', content: testLobCpp },
  { path: 'tests/fuzz_differential.cpp', zipPath: 'lob/tests/fuzz_differential.cpp', group: 'Tests & Bench', content: fuzzDifferentialCpp },
  { path: 'benchmarks/bench_lob.cpp', zipPath: 'lob/benchmarks/bench_lob.cpp', group: 'Tests & Bench', content: benchLobCpp },
  { path: 'CMakeLists.txt', zipPath: 'lob/CMakeLists.txt', group: 'Build', content: cmakeContent },
  { path: 'README.md', zipPath: 'lob/README.md', group: 'Build', content: readmeContent },
];

export const VERIFIED_RESULTS = {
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
    { label: 'p50', ns: 181, cycles: 286 },
    { label: 'p90', ns: 303, cycles: 540 },
    { label: 'p99', ns: 562, cycles: 1106 },
    { label: 'p99.9', ns: 1039, cycles: 1844 },
  ],
};

export const COMPLEXITY_ROWS = [
  { op: 'Add (passive)', avg: 'O(1)', worst: 'O(1)', mech: 'Pool + FlatOrderMap + DLL + Bitmap' },
  { op: 'Match (per fill)', avg: 'O(1)', worst: 'O(1)', mech: 'DLL pop + Bitmap reset + Pool push' },
  { op: 'Cancel', avg: 'O(1)', worst: 'O(1) exp', mech: 'Fibonacci hash + DLL unlink + backward-shift' },
  { op: 'Modify (size down)', avg: 'O(1)', worst: 'O(1)', mech: 'In-place decrement · keeps FIFO' },
  { op: 'Modify (size up / price)', avg: 'O(1)', worst: 'O(1) + fills', mech: 'Unlink + tail insert · resets FIFO' },
  { op: 'Best bid / ask', avg: 'O(1)', worst: 'O(1)', mech: 'Cached index · lzcnt / tzcnt' },
  { op: 'OBI (depth k)', avg: 'O(k)', worst: 'O(k)', mech: 'Bitmap prev_set / next_set' },
  { op: 'Queue position', avg: 'O(q)', worst: 'O(q)', mech: 'DLL scan ahead of node' },
];
