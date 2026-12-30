import { useState } from 'react';
import { REPO_FILES } from './data/repoFiles';
import { buildZipBlob, triggerDownload } from './lib/zipExport';
import { OverviewSection } from './components/OverviewSection';
import { SimulatorSection } from './components/SimulatorSection';
import { CodeBrowserSection } from './components/CodeBrowserSection';
import { VerificationSection } from './components/VerificationSection';

type ActiveTab = 'overview' | 'simulator' | 'code' | 'verification';

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'simulator', label: 'Live Simulator' },
  { id: 'code', label: 'Source Code' },
  { id: 'verification', label: 'Verification' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');

  const handleDownloadZip = () => {
    const blob = buildZipBlob(REPO_FILES.map((f) => ({ path: f.zipPath, content: f.content })));
    triggerDownload(blob, 'lob-cpp20.zip');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ZeroAlloc LOB
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#0F4C81] text-slate-900'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleDownloadZip}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3B66] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Download Zip
          </button>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium text-slate-600">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1 whitespace-nowrap shrink-0 ${
                activeTab === item.id ? 'text-[#0F4C81] font-semibold' : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {activeTab === 'overview' && <OverviewSection onNavigate={setActiveTab} />}
        {activeTab === 'simulator' && <SimulatorSection />}
        {activeTab === 'code' && <CodeBrowserSection onDownloadZip={handleDownloadZip} />}
        {activeTab === 'verification' && <VerificationSection />}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>Header-only C++20 Limit Order Book &amp; Matching Engine</span>
          <span>11 repository files · zero external dependencies</span>
        </div>
      </footer>
    </div>
  );
}
