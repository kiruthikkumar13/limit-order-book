import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { VERIFIED_RESULTS } from '../data/repoFiles';

const CMAKE_CMD = `cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j
ctest --test-dir build --output-on-failure
./build/bench_lob`;

export function VerificationSection() {
  const [copied, setCopied] = useState(false);
  const maxNs = Math.max(...VERIFIED_RESULTS.percentiles.map((p) => p.ns));

  const copyCmd = async () => {
    try {
      await navigator.clipboard.writeText(CMAKE_CMD);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">Verification</h1>

      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-4">
        <div className="text-sm font-semibold text-slate-900">Latency Percentiles</div>
        <div className="space-y-3">
          {VERIFIED_RESULTS.percentiles.map((p) => {
            const pct = Math.max(8, Math.round((p.ns / maxNs) * 100));
            return (
              <div key={p.label} className="grid grid-cols-12 items-center gap-3 text-xs font-mono tabular-nums">
                <div className="col-span-2 sm:col-span-1 font-semibold text-slate-700">{p.label}</div>
                <div className="col-span-6 sm:col-span-8 bg-slate-100 h-6 rounded-sm overflow-hidden">
                  <div className="h-full bg-[#0F4C81] rounded-sm" style={{ width: `${pct}%` }} />
                </div>
                <div className="col-span-4 sm:col-span-3 text-right text-slate-900">
                  {p.ns} ns <span className="text-slate-500">({p.cycles} cyc)</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
          test_lob
        </div>
        <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto">{VERIFIED_RESULTS.unitOutput}</pre>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
          fuzz_differential
        </div>
        <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto">{VERIFIED_RESULTS.fuzzOutput}</pre>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
          bench_lob
        </div>
        <pre className="p-4 text-xs font-mono text-slate-800 overflow-x-auto">{VERIFIED_RESULTS.benchOutput}</pre>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <span className="text-xs font-semibold text-slate-700">CMake</span>
          <button
            type="button"
            onClick={copyCmd}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="p-4 text-xs font-mono text-slate-100 bg-[#0F172A] overflow-x-auto">{CMAKE_CMD}</pre>
      </div>
    </div>
  );
}
