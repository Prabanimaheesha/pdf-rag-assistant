import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileCheck2,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Square,
  X,
} from 'lucide-react';

const VOICE_LANG_STORAGE_KEY = 'docmind_voice_lang';
const VOICE_LANGUAGES = [
  { code: 'en-US', shortLabel: 'EN', fullLabel: 'English (US)' },
  { code: 'si-LK', shortLabel: 'සිං', fullLabel: 'සිංහල (Sinhala)' },
];

function getSpeechRecognitionApi() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function readStoredVoiceLang() {
  try {
    const saved = window.localStorage.getItem(VOICE_LANG_STORAGE_KEY);
    if (saved === 'si-LK' || saved === 'en-US') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'en-US';
}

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
  const [voiceLang, setVoiceLang] = useState(readStoredVoiceLang);
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState(null);

  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const baseTextRef = useRef('');
  const manualStopRef = useRef(false);
  const noticeTimerRef = useRef(null);

  const speechSupported = Boolean(getSpeechRecognitionApi());
  const currentLangMeta =
    VOICE_LANGUAGES.find((l) => l.code === voiceLang) || VOICE_LANGUAGES[0];
  const nextLangMeta =
    VOICE_LANGUAGES.find((l) => l.code !== voiceLang) || VOICE_LANGUAGES[1];

  const showVoiceNotice = useCallback((msg) => {
    setVoiceNotice(msg);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setVoiceNotice(null);
      noticeTimerRef.current = null;
    }, 5500);
  }, []);

  const stopVoiceInput = useCallback((shouldFocus = false) => {
    manualStopRef.current = true;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore if already stopped
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    if (shouldFocus) {
      setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (isStreaming && isListening) {
      stopVoiceInput(false);
    }
  }, [isStreaming, isListening, stopVoiceInput]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const handleToggleVoiceLang = () => {
    const nextCode = nextLangMeta.code;
    setVoiceLang(nextCode);
    try {
      window.localStorage.setItem(VOICE_LANG_STORAGE_KEY, nextCode);
    } catch {
      // Ignore storage write errors
    }
    if (isListening) {
      stopVoiceInput(false);
    }
  };

  const handleToggleVoice = () => {
    if (isListening) {
      stopVoiceInput(true);
      return;
    }

    const SpeechRecognitionApi = getSpeechRecognitionApi();
    if (!SpeechRecognitionApi) {
      showVoiceNotice(
        "Voice input isn't supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    setVoiceNotice(null);
    manualStopRef.current = false;
    baseTextRef.current = value.trimEnd();

    try {
      const recognition = new SpeechRecognitionApi();
      recognition.lang = voiceLang;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let finalSegment = '';
        let interimSegment = '';

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript || '';
          if (result.isFinal) {
            finalSegment += transcript;
          } else {
            interimSegment += transcript;
          }
        }

        const spoken = [finalSegment.trim(), interimSegment.trim()]
          .filter(Boolean)
          .join(' ');
        const combined = [baseTextRef.current, spoken]
          .filter(Boolean)
          .join(' ');
        setValue(combined);
      };

      recognition.onerror = (event) => {
        const errCode = event?.error || '';
        if (errCode === 'aborted' && manualStopRef.current) {
          return;
        }
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          showVoiceNotice(
            'Microphone access was denied. Allow mic permission in your browser settings.'
          );
        } else if (errCode === 'audio-capture') {
          showVoiceNotice('No microphone was detected on this device.');
        } else if (errCode === 'no-speech') {
          showVoiceNotice('No speech detected. Click the mic and try speaking again.');
        } else if (errCode === 'network') {
          showVoiceNotice('Voice recognition network error. Please try again.');
        } else {
          showVoiceNotice('Could not capture voice input. Please try again.');
        }
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      showVoiceNotice('Could not start voice input. Please check mic permissions.');
      setIsListening(false);
      recognitionRef.current = null;
    }
  };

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
    if (isListening) {
      stopVoiceInput(false);
    }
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

      {/* Voice Input Controls: EN / සිං language pill + Microphone button */}
      {!isStreaming && (
        <div className="group/voice flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!hasPdfs || isUploading}
            onClick={handleToggleVoiceLang}
            title={`Voice language: ${currentLangMeta.fullLabel} — click to switch to ${nextLangMeta.fullLabel}`}
            aria-label={`Switch voice language to ${nextLangMeta.fullLabel}`}
            className={`inline-flex h-6 items-center justify-center rounded-full border px-2 text-[10.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer ${
              isListening
                ? 'border-rose-400/40 bg-rose-500/15 text-rose-200 opacity-100'
                : 'border-white/[0.1] bg-[#242424] text-[#A8A8A8] opacity-75 hover:border-[#22D3EE]/40 hover:bg-[#343434] hover:text-[#ECECEC] group-hover/voice:opacity-100'
            }`}
          >
            {currentLangMeta.shortLabel}
          </button>

          <button
            type="button"
            disabled={!hasPdfs || isUploading}
            onClick={handleToggleVoice}
            title={
              !speechSupported
                ? 'Voice input is not supported in this browser'
                : isListening
                  ? `Stop listening (${currentLangMeta.fullLabel})`
                  : `Voice input (${currentLangMeta.fullLabel})`
            }
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            aria-pressed={isListening}
            className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer ${
              isListening
                ? 'bg-rose-500/20 text-rose-400 ring-2 ring-rose-500/50 animate-pulse hover:bg-rose-500/30'
                : speechSupported
                  ? 'text-[#B4B4B4] hover:bg-white/10 hover:text-[#ECECEC]'
                  : 'text-[#6E6E6E] hover:bg-white/5 hover:text-[#9B9B9B]'
            }`}
          >
            {speechSupported ? (
              <Mic className="h-[17px] w-[17px]" />
            ) : (
              <MicOff className="h-[17px] w-[17px]" />
            )}
          </button>
        </div>
      )}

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

  const voiceStatusRow =
    isListening || voiceNotice ? (
      <div className="mt-1.5 flex items-center justify-center">
        {isListening ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-0.5 text-[11px] font-medium text-rose-200">
            <span className="h-2 w-2 rounded-full bg-rose-400 animate-ping" />
            <span>
              Listening ({currentLangMeta.fullLabel})… Click mic to stop
            </span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#1B1B1B] px-3 py-0.5 text-[11px] text-[#B4B4B4]">
            <span>{voiceNotice}</span>
            <button
              type="button"
              onClick={() => setVoiceNotice(null)}
              aria-label="Dismiss voice notice"
              className="rounded-full p-0.5 text-[#8E8E8E] hover:text-[#ECECEC] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    ) : null;

  if (variant === 'centered') {
    return (
      <div className="w-full">
        {bar}
        {voiceStatusRow}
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
        {voiceStatusRow}
        <p className="mt-2 text-center text-[11px] text-[#8E8E8E]">
          DocMind answers strictly from your uploaded PDFs.
        </p>
      </div>
    </div>
  );
}
