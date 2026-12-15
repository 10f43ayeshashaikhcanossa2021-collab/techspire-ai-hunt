import React from 'react';
import { CheckCircle2, FileText, Sparkles } from 'lucide-react';
import { Logo } from '@/components/Logo';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  return (
    <div className="min-h-dvh grid lg:grid-cols-2 bg-slate-50">
      <div className="hidden lg:flex flex-col justify-between bg-[#0B1120] text-white p-10 xl:p-14 border-r border-slate-800">
        <div>
          <Logo variant="light" />
        </div>

        <div className="space-y-6 max-w-md">
          <div className="inline-flex items-center gap-2 rounded-md border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <Sparkles className="w-3.5 h-3.5" />
            AI-Assisted Sales Research &amp; Pitch Intelligence
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight leading-tight">
            Discover, research, and craft tailored B2B sales pitches with evidence.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Built for TechSpire consulting workflows: campaign-first lead discovery,
            evidence-backed website research, Gemini AI opportunity briefs, transparent
            lead scoring, and founder-approved sales pitches.
          </p>

          <ul className="space-y-3 pt-2 text-sm text-slate-300">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>Organisation-isolated PostgreSQL &amp; Row Level Security</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>Explainable 5-factor lead scoring with source URLs</span>
            </li>
            <li className="flex items-start gap-2.5">
              <FileText className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>Multi-style AI pitches for founder review, edit &amp; manual contact</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-slate-500">
          TechSpire AI Sales Hunter &middot; 7-Week Tracker v1.0
        </p>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden">
            <Logo variant="dark" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">{title}</h2>
            <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
