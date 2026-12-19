import React, { useRef } from 'react';
import {
  FileText,
  Folder,
  Layers,
  Loader2,
  PanelLeftClose,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DocMindLogo } from './DocMindLogo';

function formatPages(pages) {
  const n = Number(pages) || 0;
  return n === 1 ? '1 page' : `${n} pages`;
}

export default function Sidebar({
  isOpen,
  onCollapse,
  projects,
  activeProject,
  selectedPdf,
  onSelectPdf,
  onSelectProject,
  onOpenNewProject,
  onRequestDeleteProject,
  onUploadPdfs,
  onRemovePdf,
  isUploading,
  removingFilename,
  hasMessages,
  onClearChat,
  isStreaming,
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      onUploadPdfs(files);
    }
  };

  return (
    <aside
      className={`flex h-full shrink-0 flex-col border-r border-white/[0.08] bg-[#171717] transition-all duration-200 ease-out overflow-hidden ${
        isOpen ? 'w-[260px] opacity-100' : 'w-0 opacity-0 border-r-0 pointer-events-none'
      }`}
      aria-label="Workspace sidebar"
    >
      <div className="flex h-full w-[260px] flex-col">
        {/* Top Header: DocMind Logo + Collapse Toggle */}
        <div className="flex h-16 shrink-0 items-center justify-between px-3">
          <div className="pl-0.5">
            <DocMindLogo size={34} />
          </div>
          <button
            type="button"
            onClick={onCollapse}
            title="Close sidebar"
            aria-label="Close sidebar"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
          >
            <PanelLeftClose className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Sleek Borderless "+ New Project" Action */}
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={onOpenNewProject}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-[#ECECEC] transition-colors hover:bg-[#212121] active:bg-[#2F2F2F] cursor-pointer"
          >
            <Plus className="h-4 w-4 text-[#9B9B9B]" />
            <span>New Project</span>
          </button>
        </div>

        {/* Scrollable Projects & Active Project Files */}
        <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-5">
          {/* Projects List */}
          <section>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9B9B9B]">
              Projects
            </div>

            {projects.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[#9B9B9B]">
                No projects yet. Create one to organize your PDFs.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {projects.map((project) => {
                  const isActive = activeProject?.id === project.id;
                  return (
                    <li key={project.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => onSelectProject(project.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg py-2 pl-2.5 pr-8 text-left text-sm transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#2F2F2F] text-[#ECECEC] font-medium'
                            : 'text-[#C8C8C8] hover:bg-[#212121] hover:text-[#ECECEC]'
                        }`}
                      >
                        <Folder
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-[#ECECEC]' : 'text-[#9B9B9B]'
                          }`}
                        />
                        <span className="truncate" title={project.name}>
                          {project.name}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDeleteProject(project);
                        }}
                        title={`Delete ${project.name}`}
                        aria-label={`Delete ${project.name}`}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md text-[#9B9B9B] opacity-0 transition-all hover:bg-white/10 hover:text-red-400 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Active Project Files */}
          {activeProject && (
            <section className="border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between px-2.5 pb-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#9B9B9B]">
                  Project Files
                </span>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[#ECECEC] transition-colors hover:bg-[#2F2F2F] disabled:opacity-50 cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Reading…</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3 w-3 text-[#9B9B9B]" />
                      <span>Add PDFs</span>
                    </>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              {activeProject.pdfs && activeProject.pdfs.length > 0 ? (
                <ul className="space-y-0.5">
                  {/* Clickable "All PDFs" scope option */}
                  <li>
                    <button
                      type="button"
                      onClick={() => onSelectPdf(null)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                        selectedPdf === null
                          ? 'bg-[#2F2F2F] font-medium text-[#ECECEC] ring-1 ring-[#22D3EE]/30'
                          : 'text-[#C8C8C8] hover:bg-[#212121] hover:text-[#ECECEC]'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Layers
                          className={`h-3.5 w-3.5 shrink-0 ${
                            selectedPdf === null ? 'text-[#22D3EE]' : 'text-[#9B9B9B]'
                          }`}
                        />
                        <span>All PDFs</span>
                      </span>
                      <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#9B9B9B]">
                        {activeProject.pdfs.length}
                      </span>
                    </button>
                  </li>

                  {/* Individual clickable PDF rows */}
                  {activeProject.pdfs.map((pdf) => {
                    const isRemoving = removingFilename === pdf.filename;
                    const isSelected = selectedPdf === pdf.filename;
                    return (
                      <li key={pdf.filename} className="group relative">
                        <button
                          type="button"
                          onClick={() => onSelectPdf(pdf.filename)}
                          className={`flex w-full items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-8 text-left text-sm transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#2F2F2F] text-[#ECECEC] ring-1 ring-[#22D3EE]/35'
                              : 'text-[#D4D4D4] hover:bg-[#212121]'
                          }`}
                        >
                          <FileText
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected ? 'text-[#22D3EE]' : 'text-[#9B9B9B]'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className={`truncate text-[13px] ${
                                isSelected
                                  ? 'font-medium text-white'
                                  : 'text-[#ECECEC]'
                              }`}
                              title={pdf.filename}
                            >
                              {pdf.filename}
                            </div>
                            <div className="text-[11px] text-[#9B9B9B]">
                              {formatPages(pdf.pages)}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={isRemoving || isUploading}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemovePdf(pdf.filename);
                          }}
                          title={`Remove ${pdf.filename}`}
                          aria-label={`Remove ${pdf.filename}`}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md text-[#9B9B9B] opacity-0 transition-all hover:bg-white/10 hover:text-red-400 group-hover:opacity-100 focus:opacity-100 disabled:opacity-60 cursor-pointer"
                        >
                          {isRemoving ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <X className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-2.5 py-1.5 text-xs text-[#9B9B9B]">
                  No PDFs in this project yet.
                </p>
              )}
            </section>
          )}
        </div>

        {/* Bottom Utility Area */}
        <div className="shrink-0 border-t border-white/[0.08] px-2.5 py-2.5 space-y-1.5">
          {activeProject && hasMessages && (
            <button
              type="button"
              disabled={isStreaming}
              onClick={onClearChat}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#9B9B9B] transition-colors hover:bg-[#212121] hover:text-[#ECECEC] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
          <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-[#7A7A7A]">
            <span>DocMind</span>
            <span>Grounded PDF AI</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
