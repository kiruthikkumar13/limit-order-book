import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { VERIFIED_RESULTS } from '../data/repoFiles';

const BUILD_COMMANDS = `cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j
ctest --test-dir build --output-on-failure
./build/bench_lob`;

const DIRECT_GPP_COMMANDS = `g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude tests/test_lob.cpp -o test_lob && ./test_lob
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude tests/fuzz_differential.cpp -o fuzz_differential && ./fuzz_differential
g++ -std=c++20 -O3 -march=native -Wall -Wextra -Werror -Iinclude benchmarks/bench_lob.cpp -o bench_lob && ./bench_lob`;

export function VerificationSection() {
  const [copiedKey, setCopiedKey] = useState<'cmake' | 'gpp' | null>(null);
  const maxNs = Math.max(...VERIFIED_RESULTS.percentiles.map((p) => p.ns));

  const copyCmd = async (key: 'cmake' | 'gpp', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Verification &amp; Benchmark Results
        </h1>
        <p className="text-sm text-slate-600">
          Actual execution output compiled locally with <span className="font-mono text-xs">{VERIFIED_RESULTS.compiler}</span> using{' '}
          <span className="font-mono text-xs">{VERIFIED_RESULTS.flags}</span>.
        </p>
      </div>

      {/* Latency percentile bars */}
      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Per-Operation Latency Percentiles (Timed Loop)
            </h2>
            <p className="text-xs text-slate-500">
              500,000 synthetic operations (add, cancel, modify, sweep) with 24,395 peak live resting orders. Timed loop includes <code className="font-mono">steady_clock</code> + <code className="font-mono">rdtscp</code> pair overhead; uninstrumented sustained rate is 11.0 M ops/sec (90.5 ns/op avg).
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {VERIFIED_RESULTS.percentiles.map((p) => {
            const pct = Math.max(8, Math.round((p.ns / maxNs) * 100));
            return (
              <div key={p.label} className="grid grid-cols-12 items-center gap-3 text-xs font-mono tabular-nums">
                <div className="col-span-2 sm:col-span-1 font-semibold text-slate-700">{p.label}</div>
                <div className="col-span-6 sm:col-span-8 bg-slate-100 h-6 rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#0F4C81] rounded-sm transition-transform"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="col-span-4 sm:col-span-3 text-right text-slate-900">
                  {p.ns.toFixed(0)} ns <span className="text-slate-500">({p.cycles} cyc)</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Verbatim stdout */}
      <section className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
            1. Deterministic Unit Tests (tests/test_lob.cpp)
          </div>
          <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto bg-white">
            {VERIFIED_RESULTS.unitOutput}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
            2. Randomized Differential Fuzzer (tests/fuzz_differential.cpp)
          </div>
          <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto bg-white">
            {VERIFIED_RESULTS.fuzzOutput}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
            3. Synthetic Micro-Benchmark (benchmarks/bench_lob.cpp)
          </div>
          <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto bg-white">
            {VERIFIED_RESULTS.benchOutput}
          </pre>
        </div>
      </section>

      {/* Build Commands */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <span className="text-xs font-semibold text-slate-700">CMake Build &amp; Run</span>
            <button
              type="button"
              onClick={() => copyCmd('cmake', BUILD_COMMANDS)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              {copiedKey === 'cmake' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'cmake' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 text-xs font-mono text-slate-100 bg-[#0F172A] overflow-x-auto">
            {BUILD_COMMANDS}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <span className="text-xs font-semibold text-slate-700">Direct g++ Compilation</span>
            <button
              type="button"
              onClick={() => copyCmd('gpp', DIRECT_GPP_COMMANDS)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              {copiedKey === 'gpp' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'gpp' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 text-xs font-mono text-slate-100 bg-[#0F172A] overflow-x-auto">
            {DIRECT_GPP_COMMANDS}
          </pre>
        </div>
      </section>
    </div>
  );
}
