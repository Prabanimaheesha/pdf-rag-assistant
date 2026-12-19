import React, { useRef, useState } from 'react';
import {
  FileText,
  HelpCircle,
  Lightbulb,
  ListChecks,
  Loader2,
  Plus,
  UploadCloud,
} from 'lucide-react';
import { DocMindHeroLogo } from './DocMindLogo';

const STARTER_CARDS = [
  {
    icon: HelpCircle,
    title: 'Generate 5 MCQs with answers',
    subtitle: 'Practice with A–D options, explanations & page citations',
  },
  {
    icon: ListChecks,
    title: 'Summarize key exam topics',
    subtitle: 'High-yield overview across your lecture notes',
  },
  {
    icon: FileText,
    title: 'Create concise revision notes',
    subtitle: 'Structured bullet notes for quick exam prep',
  },
  {
    icon: Lightbulb,
    title: 'Explain the main concepts simply',
    subtitle: 'Break down complex ideas step by step',
  },
];

export default function EmptyState({
  projectsCount,
  activeProject,
  selectedPdf,
  onOpenNewProject,
  onUploadPdfs,
  isUploading,
  onSelectStarterPrompt,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef(null);

  // State 1: No projects exist yet
  if (projectsCount === 0 || !activeProject) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
        <DocMindHeroLogo className="mb-3" />
        <h1 className="text-2xl font-semibold tracking-tight text-[#ECECEC] sm:text-3xl">
          Welcome to DocMind
        </h1>
        <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#9B9B9B]">
          Create dedicated projects for each subject, upload your PDFs, and ask
          questions with instant page-level citations.
        </p>
        <button
          type="button"
          onClick={onOpenNewProject}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#ECECEC] px-5 py-2.5 text-sm font-medium text-[#171717] transition-colors hover:bg-white cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Create your first project</span>
        </button>
      </div>
    );
  }

  const hasPdfs = Array.isArray(activeProject.pdfs) && activeProject.pdfs.length > 0;

  // State 2: Active project has no PDFs yet -> clean centered drag & drop upload card
  if (!hasPdfs) {
    const handleFiles = (fileList) => {
      const pdfs = Array.from(fileList || []).filter((f) =>
        f.name.toLowerCase().endsWith('.pdf')
      );
      if (pdfs.length > 0) {
        onUploadPdfs(pdfs);
      }
    };

    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-lg text-center">
          <DocMindHeroLogo className="mb-2" />
          <h1 className="text-2xl font-semibold tracking-tight text-[#ECECEC]">
            Upload PDFs to {activeProject.name}
          </h1>
          <p className="mt-2 text-sm text-[#9B9B9B]">
            Answers in this project stay strictly grounded in the documents you add here.
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!isUploading) {
                handleFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => !isUploading && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`mt-7 flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-11 transition-all cursor-pointer ${
              isDragging
                ? 'border-[#7DD3FC] bg-[#2A2A2A]'
                : 'border-white/[0.15] bg-[#1B1B1B] hover:border-white/[0.28] hover:bg-[#262626]'
            }`}
          >
            {isUploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-[#7DD3FC]" />
                <p className="mt-3 text-sm font-medium text-[#ECECEC]">
                  Reading your PDFs…
                </p>
                <p className="mt-1 text-xs text-[#9B9B9B]">
                  Preparing pages for instant Q&amp;A
                </p>
              </>
            ) : (
              <>
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2F2F2F] text-[#ECECEC]">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <p className="mt-3.5 text-sm font-medium text-[#ECECEC]">
                  Drop PDF files here, or click to browse
                </p>
                <p className="mt-1 text-xs text-[#9B9B9B]">
                  Supports multiple PDF documents
                </p>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>
      </div>
    );
  }

  // State 3: Active project has PDFs and no chat yet -> Hero + 2x2 starter prompt grid
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-2xl">
        <div className="mb-7 text-center">
          <DocMindHeroLogo className="mb-2" />
          <h1 className="text-2xl font-semibold tracking-tight text-[#ECECEC] sm:text-[28px]">
            Ask anything about{' '}
            <span className="text-white">
              {selectedPdf || activeProject.name}
            </span>
          </h1>
          <p className="mt-2 text-sm text-[#9B9B9B]">
            {selectedPdf
              ? `Currently focused strictly on ${selectedPdf} with exact page citations.`
              : 'Every answer is strictly grounded in your project’s PDFs with exact page citations.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {STARTER_CARDS.map(({ icon: Icon, title, subtitle }) => (
            <button
              key={title}
              type="button"
              onClick={() => onSelectStarterPrompt(title)}
              className="group flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-[#262626] p-4 text-left transition-all hover:border-white/[0.16] hover:bg-[#2F2F2F] cursor-pointer"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1C1C1C] text-[#9B9B9B] transition-colors group-hover:text-[#ECECEC]">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#ECECEC]">{title}</div>
                <div className="mt-0.5 text-xs text-[#9B9B9B]">{subtitle}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
