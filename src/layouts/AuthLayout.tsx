import React from 'react';
import { Logo } from '../components/Logo';

interface AuthLayoutProps {
  children: React.ReactNode;
}

const CAPABILITIES = [
  {
    number: '01',
    title: 'Targeted B2B Lead Discovery',
    detail: 'Identify high-fit business accounts across industries and regions.',
  },
  {
    number: '02',
    title: 'Website & Opportunity Research',
    detail: 'Surface digital gaps, growth signals, and buying intent.',
  },
  {
    number: '03',
    title: 'Personalized Sales Intelligence',
    detail: 'Turn research into tailored outreach pitches and structured CRM pipelines.',
  },
];

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Left Brand Column — Deep Navy */}
      <aside className="hidden lg:flex lg:col-span-5 xl:col-span-5 bg-[#0B1120] text-white flex-col justify-between p-10 xl:p-14 border-r border-slate-800/80">
        <div>
          <Logo variant="light" />
          <div className="mt-16 max-w-md">
            <p className="text-sm font-medium text-indigo-400 mb-3">
              B2B Sales Intelligence Workspace
            </p>
            <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
              Discover qualified business clients with structured AI research.
            </h1>
            <p className="mt-5 text-base text-slate-300 leading-relaxed">
              TechSpire AI Sales Hunter unifies account discovery, website analysis, pitch drafting, and CRM tracking inside one disciplined revenue workspace.
            </p>
          </div>
        </div>

        <div className="space-y-6 pt-10 border-t border-slate-800/80 max-w-md">
          {CAPABILITIES.map((item) => (
            <div key={item.number} className="flex items-start gap-4">
              <span className="font-mono text-xs font-medium text-indigo-400 pt-1 tabular-nums shrink-0">
                {item.number}
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">{item.title}</h2>
                <p className="text-sm text-slate-400 mt-0.5 leading-relaxed">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Right Authentication Form Column */}
      <main className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between min-h-screen bg-white lg:bg-slate-50 p-6 sm:p-10">
        <div className="lg:hidden mb-8">
          <Logo variant="dark" />
        </div>

        <div className="flex-1 flex items-center justify-center py-4">
          <div className="w-full max-w-[440px] bg-white lg:border lg:border-slate-200 lg:rounded-xl lg:p-8 lg:shadow-xs">
            {children}
          </div>
        </div>

        <footer className="pt-6 text-center text-xs text-slate-500">
          <span>TechSpire AI Sales Hunter</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>Phase 1 Foundation Workspace</span>
        </footer>
      </main>
    </div>
  );
}
