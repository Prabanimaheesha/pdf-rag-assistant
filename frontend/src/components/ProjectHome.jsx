import React, { useRef, useState } from 'react';
import {
  Check,
  FileText,
  Folder,
  HelpCircle,
  Lightbulb,
  ListChecks,
  Loader2,
  MessageSquare,
  Pencil,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import ChatComposer from './ChatComposer';
import { DocMindHeroLogo } from './DocMindLogo';

const STUDY_ACTION_CHIPS = [
  {
    emoji: '📝',
    label: 'Exam Cheat Sheet',
    prompt:
      'Create a concise, structured 1-page exam revision cheat sheet covering the most important concepts from these notes.',
  },
  {
    emoji: '🎯',
    label: '10 Practice MCQs',
    prompt:
      'Generate 10 practice MCQs covering key concepts across these notes.',
  },
  {
    emoji: '💡',
    label: 'Key Definitions',
    prompt:
      'List the most important definitions, terms, and formulas from these notes in a clean study format.',
  },
  {
    emoji: '📋',
    label: 'Key Exam Topics',
    prompt:
      'Identify and briefly summarize the most likely high-priority exam topics from these notes.',
  },
  {
    emoji: '🗺️',
    label: 'Visual Mind Map',
    prompt:
      'Create a clear visual mind map summarizing the main topics and key relationships in these lecture notes.',
  },
];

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

function formatShortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

function formatPages(pages) {
  const n = Number(pages) || 0;
  return n === 1 ? '1 page' : `${n} pages`;
}

export default function ProjectHome({
  project,
  chats,
  selectedPdf,
  onSelectPdf,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onSendMessage,
  onStopStreaming,
  onUploadPdfs,
  onRemovePdf,
  onOpenPastPaper,
  isUploading,
  removingFilename,
  isStreaming,
}) {
  const [activeTab, setActiveTab] = useState('chats'); // 'chats' | 'sources'
  const [isDragging, setIsDragging] = useState(false);
  const [editingChatId, setEditingChatId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [composerFocusSignal, setComposerFocusSignal] = useState(0);

  const dropInputRef = useRef(null);
  const sourcesInputRef = useRef(null);

  const pdfs = Array.isArray(project.pdfs) ? project.pdfs : [];
  const hasPdfs = pdfs.length > 0;
  const hasChats = chats.length > 0;

  const handleDropFiles = (fileList) => {
    const valid = Array.from(fileList || []).filter((f) =>
      f.name.toLowerCase().endsWith('.pdf')
    );
    if (valid.length > 0) {
      onUploadPdfs(valid);
    }
  };

  const beginRename = (chat) => {
    setEditingChatId(chat.id);
    setEditingTitle(chat.title || '');
  };

  const commitRename = async (chatId) => {
    const trimmed = editingTitle.trim();
    setEditingChatId(null);
    if (!trimmed) return;
    await onRenameChat(project.id, chatId, trimmed);
  };

  // If project has NO PDFs yet -> clean centered drag-and-drop upload onboarding
  if (!hasPdfs) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-lg text-center">
          <DocMindHeroLogo className="mb-2" />
          <h1 className="text-2xl font-semibold tracking-tight text-[#ECECEC]">
            Upload PDFs to {project.name}
          </h1>
          <p className="mt-2 text-sm text-[#9B9B9B]">
            Answers in this project stay strictly grounded in the lecture notes you upload here.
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
              if (!isUploading) handleDropFiles(e.dataTransfer.files);
            }}
            onClick={() => !isUploading && dropInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                e.preventDefault();
                dropInputRef.current?.click();
              }
            }}
            className={`mt-7 flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-11 transition-all cursor-pointer ${
              isDragging
                ? 'border-[#22D3EE] bg-[#2A2A2A]'
                : 'border-white/[0.15] bg-[#1B1B1B] hover:border-white/[0.28] hover:bg-[#262626]'
            }`}
          >
            {isUploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-[#22D3EE]" />
                <p className="mt-3 text-sm font-medium text-[#ECECEC]">
                  Indexing PDFs (including scanned pages)…
                </p>
                <p className="mt-1 text-xs text-[#9B9B9B]">
                  Extracting text and preparing pages for instant Q&amp;A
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
                  Supports multiple PDF lecture notes
                </p>
              </>
            )}
            <input
              ref={dropInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              onChange={(e) => {
                handleDropFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-4 pb-10 pt-6 sm:pt-10">
      <div className="mx-auto w-full max-w-3xl">
        {/* Project Header */}
        <div className="mb-6 text-center">
          {!hasChats && (
            <DocMindHeroLogo className="mb-2 !w-36 sm:!w-40" />
          )}
          <div className="inline-flex items-center justify-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2A2A2A] text-[#22D3EE] ring-1 ring-white/[0.08]">
              <Folder className="h-4.5 w-4.5" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#ECECEC] sm:text-[28px]">
              {project.name}
            </h1>
          </div>
          <p className="mt-1.5 text-xs text-[#9B9B9B]">
            {selectedPdf
              ? `Focused on ${selectedPdf} · Grounded with exact page citations`
              : `${pdfs.length} ${pdfs.length === 1 ? 'PDF' : 'PDFs'} ready · Every answer is strictly grounded in your notes`}
          </p>
        </div>

        {/* Centered ChatGPT-Style Project Composer */}
        <ChatComposer
          variant="centered"
          activeProject={project}
          selectedPdf={selectedPdf}
          onSend={onSendMessage}
          onStop={onStopStreaming}
          onAttachPdfs={onUploadPdfs}
          onOpenPastPaper={onOpenPastPaper}
          isStreaming={isStreaming}
          isUploading={isUploading}
          focusSignal={composerFocusSignal}
        />

        {/* One-Click Study Action Chips */}
        <div
          className="mt-4 flex flex-wrap items-center justify-center gap-2"
          aria-label="Quick study actions"
        >
          {STUDY_ACTION_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={isStreaming || isUploading}
              onClick={() => onSendMessage(chip.prompt)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#1A1A1A] px-3.5 py-1.5 text-xs font-medium text-[#D4D4D4] transition-all hover:border-[#22D3EE]/40 hover:bg-[#262626] hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <span aria-hidden="true">{chip.emoji}</span>
              <span>{chip.label}</span>
            </button>
          ))}
        </div>

        {/* Pill Tabs: Chats | Sources */}
        <div className="mt-8">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
            <div className="inline-flex items-center gap-1 rounded-full bg-[#191919] p-1 border border-white/[0.06]">
              <button
                type="button"
                onClick={() => setActiveTab('chats')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'chats'
                    ? 'bg-[#2F2F2F] text-[#ECECEC]'
                    : 'text-[#9B9B9B] hover:text-[#ECECEC]'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chats</span>
                <span className="rounded-full bg-white/[0.07] px-1.5 py-0.2 text-[10px] text-[#B4B4B4]">
                  {chats.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sources')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'sources'
                    ? 'bg-[#2F2F2F] text-[#ECECEC]'
                    : 'text-[#9B9B9B] hover:text-[#ECECEC]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Sources</span>
                <span className="rounded-full bg-white/[0.07] px-1.5 py-0.2 text-[10px] text-[#B4B4B4]">
                  {pdfs.length}
                </span>
              </button>
            </div>

            {activeTab === 'sources' && (
              <>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => sourcesInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#262626] px-3 py-1.5 text-xs font-medium text-[#ECECEC] transition-colors hover:bg-[#323232] disabled:opacity-50 cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                      <span>Indexing PDFs (including scanned pages)…</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5 text-[#9B9B9B]" />
                      <span>Add PDFs</span>
                    </>
                  )}
                </button>
                <input
                  ref={sourcesInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  onChange={(e) => {
                    handleDropFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </>
            )}
          </div>

          {/* Tab Panel: Chats */}
          {activeTab === 'chats' && (
            <div className="mt-4">
              {hasChats ? (
                <ul className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#1B1B1B]/70 overflow-hidden">
                  {chats.map((chat) => {
                    const isEditing = editingChatId === chat.id;
                    return (
                      <li
                        key={chat.id}
                        className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#262626]"
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitRename(chat.id);
                            }}
                            className="flex flex-1 items-center gap-2"
                          >
                            <input
                              type="text"
                              autoFocus
                              maxLength={120}
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setEditingChatId(null);
                              }}
                              className="flex-1 rounded-lg border border-white/[0.18] bg-[#171717] px-2.5 py-1 text-sm text-[#ECECEC] focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save chat title"
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2F2F2F] text-emerald-400 hover:bg-[#383838] cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingChatId(null)}
                              aria-label="Cancel rename"
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onSelectChat(project.id, chat.id)}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                            >
                              <MessageSquare className="h-4 w-4 shrink-0 text-[#9B9B9B]" />
                              <span
                                className="truncate text-sm font-medium text-[#ECECEC]"
                                title={chat.title}
                              >
                                {chat.title}
                              </span>
                            </button>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="text-xs text-[#8E8E8E] group-hover:hidden">
                                {formatShortDate(chat.updated_at || chat.created_at)}
                              </span>
                              <div className="hidden items-center gap-1 group-hover:flex">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    beginRename(chat);
                                  }}
                                  title="Rename chat"
                                  aria-label="Rename chat"
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteChat(project.id, chat.id);
                                  }}
                                  title="Delete chat"
                                  aria-label="Delete chat"
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div>
                  <p className="mb-3 text-xs font-medium text-[#9B9B9B]">
                    Try a quick study prompt to start your first chat:
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {STARTER_CARDS.map(({ icon: Icon, title, subtitle }) => (
                      <button
                        key={title}
                        type="button"
                        onClick={() => onSendMessage(title)}
                        className="group flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-[#262626] p-4 text-left transition-all hover:border-white/[0.16] hover:bg-[#2F2F2F] cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1C1C1C] text-[#9B9B9B] transition-colors group-hover:text-[#ECECEC]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#ECECEC]">
                            {title}
                          </div>
                          <div className="mt-0.5 text-xs text-[#9B9B9B]">
                            {subtitle}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab Panel: Sources */}
          {activeTab === 'sources' && (
            <div className="mt-4">
              <ul className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#1B1B1B]/70 overflow-hidden">
                {pdfs.map((pdf) => {
                  const isSelected = selectedPdf === pdf.filename;
                  const isRemoving = removingFilename === pdf.filename;
                  return (
                    <li
                      key={pdf.filename}
                      className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#262626] ${
                        isSelected ? 'bg-[#262626]/80' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FileText
                          className={`h-4 w-4 shrink-0 ${
                            isSelected ? 'text-[#22D3EE]' : 'text-[#9B9B9B]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div
                            className="truncate text-sm font-medium text-[#ECECEC]"
                            title={pdf.filename}
                          >
                            {pdf.filename}
                          </div>
                          <div className="text-xs text-[#9B9B9B]">
                            {formatPages(pdf.pages)}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPdf(pdf.filename);
                            setComposerFocusSignal((n) => n + 1);
                          }}
                          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#22D3EE]/50 bg-[#22D3EE]/15 text-[#22D3EE]'
                              : 'border-white/[0.1] bg-[#2A2A2A] text-[#ECECEC] hover:border-white/[0.22] hover:bg-[#343434]'
                          }`}
                        >
                          {isSelected ? 'Focused' : 'Chat with this PDF'}
                        </button>
                        <button
                          type="button"
                          disabled={isRemoving || isUploading}
                          onClick={() => onRemovePdf(pdf.filename)}
                          title={`Remove ${pdf.filename}`}
                          aria-label={`Remove ${pdf.filename}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-red-400 disabled:opacity-50 cursor-pointer"
                        >
                          {isRemoving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <X className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
