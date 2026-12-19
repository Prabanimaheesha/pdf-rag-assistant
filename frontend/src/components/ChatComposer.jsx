import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileCheck2, Loader2, Plus, Square } from 'lucide-react';

export default function ChatComposer({
  activeProject,
  selectedPdf,
  onSend,
  onStop,
  onAttachPdfs,
  onOpenPastPaper,
  isStreaming,
  isUploading,
  variant = 'bottom', // 'bottom' | 'centered'
  focusSignal = 0,
}) {
  const [value, setValue] = useState('');
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  const hasProject = Boolean(activeProject);
  const hasPdfs =
    hasProject &&
    Array.isArray(activeProject.pdfs) &&
    activeProject.pdfs.length > 0;

  const canSend =
    hasPdfs && !isStreaming && !isUploading && value.trim().length > 0;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  useEffect(() => {
    if (focusSignal > 0 && hasPdfs) {
      textareaRef.current?.focus();
    }
  }, [focusSignal, hasPdfs]);

  const submit = () => {
    if (!canSend) return;
    const text = value.trim();
    setValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    onSend(text);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleAttachChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      onAttachPdfs(files);
    }
  };

  const placeholder = !hasProject
    ? 'Create a project in the sidebar to start chatting…'
    : !hasPdfs
      ? `Attach a PDF to ${activeProject.name} to start chatting…`
      : variant === 'centered'
        ? selectedPdf
          ? `New chat about ${selectedPdf}…`
          : `New chat in ${activeProject.name}…`
        : selectedPdf
          ? `Ask anything about ${selectedPdf}…`
          : `Ask anything about ${activeProject.name}…`;

  const bar = (
    <div className="flex items-end gap-2 rounded-3xl border border-white/[0.09] bg-[#2F2F2F] px-3 py-2.5 shadow-[0_6px_28px_rgba(0,0,0,0.3)] transition-colors focus-within:border-white/[0.2]">
      {/* Integrated "+" Add Lecture Notes button */}
      <button
        type="button"
        disabled={!hasProject || isUploading || isStreaming}
        onClick={() => fileInputRef.current?.click()}
        title={
          hasProject
            ? `Add Lecture Notes to ${activeProject.name}`
            : 'Create a project first'
        }
        aria-label="Add Lecture Notes"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#B4B4B4] transition-colors hover:bg-white/10 hover:text-[#ECECEC] disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer"
      >
        {isUploading ? (
          <Loader2 className="h-[18px] w-[18px] animate-spin text-[#22D3EE]" />
        ) : (
          <Plus className="h-[18px] w-[18px]" />
        )}
      </button>

      {/* Dedicated "Past Paper" solver button */}
      <button
        type="button"
        disabled={!hasPdfs || isUploading || isStreaming}
        onClick={onOpenPastPaper}
        title={
          hasPdfs
            ? `Solve Past Paper using ${activeProject.name}'s lecture notes`
            : 'Upload lecture notes first to solve a past paper'
        }
        aria-label="Solve Past Paper"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#252525] px-2.5 text-xs font-medium text-[#C8C8C8] transition-colors hover:border-[#22D3EE]/35 hover:bg-[#363636] hover:text-[#ECECEC] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/[0.08] disabled:hover:bg-[#252525] cursor-pointer"
      >
        <FileCheck2 className="h-3.5 w-3.5 text-[#22D3EE]" />
        <span className="hidden sm:inline">Past Paper</span>
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        onChange={handleAttachChange}
        className="hidden"
      />

      {/* Auto-resizing textarea */}
      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        disabled={!hasPdfs || isStreaming}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="max-h-[180px] min-h-[28px] flex-1 resize-none bg-transparent py-1 text-[15px] leading-relaxed text-[#ECECEC] placeholder-[#9B9B9B] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      />

      {/* Crisp circular Send (↑) button — transforms into Stop (■) while streaming */}
      {isStreaming ? (
        <button
          type="button"
          onClick={onStop}
          title="Stop generating"
          aria-label="Stop generating"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ECECEC] text-[#171717] transition-all hover:bg-white cursor-pointer"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
        </button>
      ) : (
        <button
          type="button"
          disabled={!canSend}
          onClick={submit}
          title="Send message"
          aria-label="Send message"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ECECEC] text-[#171717] transition-all hover:bg-white disabled:bg-white/15 disabled:text-[#7A7A7A] disabled:cursor-not-allowed cursor-pointer"
        >
          <ArrowUp className="h-4 w-4 stroke-[2.5]" />
        </button>
      )}
    </div>
  );

  if (variant === 'centered') {
    return (
      <div className="w-full">
        {bar}
        <p className="mt-2 text-center text-[11px] text-[#8E8E8E]">
          DocMind answers strictly from your uploaded PDFs.
        </p>
      </div>
    );
  }

  return (
    <div className="shrink-0 bg-[#212121] px-4 pb-3 pt-2">
      <div className="mx-auto w-full max-w-3xl">
        {bar}
        <p className="mt-2 text-center text-[11px] text-[#8E8E8E]">
          DocMind answers strictly from your uploaded PDFs.
        </p>
      </div>
    </div>
  );
}
