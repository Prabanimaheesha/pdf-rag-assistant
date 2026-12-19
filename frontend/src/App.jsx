import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  Folder,
  Loader2,
  PanelLeftOpen,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  clearChatHistory,
  createProject,
  deleteProject,
  getChatHistory,
  getDefaultRules,
  listProjects,
  removeProjectPdf,
  streamProjectChat,
  streamSolvePastPaper,
  updateProjectRules,
  uploadProjectPdfs,
} from './api/docmindApi';
import ChatComposer from './components/ChatComposer';
import EmptyState from './components/EmptyState';
import MessageItem from './components/MessageItem';
import {
  ConfirmDeleteModal,
  NewProjectModal,
  PastPaperModal,
  ProjectRulesModal,
} from './components/Modals';
import Sidebar from './components/Sidebar';

function formatPdfBadge(count) {
  if (count === 0) return 'No PDFs';
  return count === 1 ? '1 PDF' : `${count} PDFs`;
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [selectedPdf, setSelectedPdf] = useState(null);
  const [defaultRules, setDefaultRules] = useState([]);
  const [messages, setMessages] = useState([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [removingFilename, setRemovingFilename] = useState(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [banner, setBanner] = useState(null); // { type: 'error' | 'info', text: string }

  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [pastPaperModalOpen, setPastPaperModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState(null);

  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  // Smooth auto-scroll on new messages or streaming tokens
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  // Initial load of projects & read-only default academic rules
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [data, rules] = await Promise.all([
          listProjects(),
          getDefaultRules().catch(() => []),
        ]);
        if (cancelled) return;
        setProjects(data);
        setDefaultRules(Array.isArray(rules) ? rules : []);
        if (data.length > 0) {
          setActiveProjectId(data[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          setBanner({
            type: 'error',
            text: err.message || 'Unable to connect to DocMind server.',
          });
        }
      } finally {
        if (!cancelled) setIsLoadingProjects(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Reset PDF scope and load chat history whenever active project changes
  useEffect(() => {
    setSelectedPdf(null);
    if (!activeProjectId) {
      setMessages([]);
      return;
    }

    // Abort any active stream if user switches projects
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
    }

    let cancelled = false;
    setIsLoadingChat(true);
    (async () => {
      try {
        const history = await getChatHistory(activeProjectId);
        if (!cancelled) {
          setMessages(Array.isArray(history) ? history : []);
        }
      } catch (err) {
        if (!cancelled) {
          setMessages([]);
          setBanner({ type: 'error', text: err.message });
        }
      } finally {
        if (!cancelled) setIsLoadingChat(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeProjectId]);

  const handleCreateProject = useCallback(async (name) => {
    const created = await createProject(name);
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setMessages([]);
    setBanner(null);
  }, []);

  const handleDeleteProject = useCallback(
    async (projectId) => {
      try {
        await deleteProject(projectId);
        setProjects((prev) => {
          const remaining = prev.filter((p) => p.id !== projectId);
          if (activeProjectId === projectId) {
            setActiveProjectId(remaining.length > 0 ? remaining[0].id : null);
          }
          return remaining;
        });
        setBanner(null);
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      }
    },
    [activeProjectId]
  );

  const handleUploadPdfs = useCallback(
    async (files) => {
      if (!activeProjectId || !files.length) return;
      setIsUploading(true);
      setBanner(null);
      try {
        const updated = await uploadProjectPdfs(activeProjectId, files);
        setProjects((prev) =>
          prev.map((p) => (p.id === activeProjectId ? updated : p))
        );
        if (
          Array.isArray(updated.skipped_files) &&
          updated.skipped_files.length > 0 &&
          (!updated.added_files || updated.added_files.length === 0)
        ) {
          setBanner({
            type: 'info',
            text: `Already in this project: ${updated.skipped_files.join(', ')}`,
          });
        }
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      } finally {
        setIsUploading(false);
      }
    },
    [activeProjectId]
  );

  const handleRemovePdf = useCallback(
    async (filename) => {
      if (!activeProjectId) return;
      setRemovingFilename(filename);
      setBanner(null);
      try {
        const updated = await removeProjectPdf(activeProjectId, filename);
        setProjects((prev) =>
          prev.map((p) => (p.id === activeProjectId ? updated : p))
        );
        if (selectedPdf === filename) {
          setSelectedPdf(null);
        }
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      } finally {
        setRemovingFilename(null);
      }
    },
    [activeProjectId, selectedPdf]
  );

  const handleSaveProjectRules = useCallback(async (projectId, customRules) => {
    const updated = await updateProjectRules(projectId, customRules);
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? updated : p))
    );
  }, []);

  const handleClearChat = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      await clearChatHistory(activeProjectId);
      setMessages([]);
      setBanner(null);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }, [activeProjectId]);

  const handleSendMessage = useCallback(
    async (question) => {
      if (!activeProjectId || isStreaming) return;
      const cleaned = question.trim();
      if (!cleaned) return;

      setBanner(null);
      setIsStreaming(true);

      // Optimistically append user message + empty assistant placeholder
      setMessages((prev) => [
        ...prev,
        { role: 'user', content: cleaned },
        { role: 'assistant', content: '', sources: [] },
      ]);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        await streamProjectChat(activeProjectId, cleaned, {
          selectedPdf,
          signal: controller.signal,
          onToken: (token) => {
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last.role === 'assistant') {
                next[next.length - 1] = {
                  ...last,
                  content: (last.content || '') + token,
                };
              }
              return next;
            });
          },
          onSources: (sources) => {
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last.role === 'assistant') {
                next[next.length - 1] = { ...last, sources };
              }
              return next;
            });
          },
          onError: (errMsg) => {
            setBanner({ type: 'error', text: errMsg });
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -1);
              }
              return prev;
            });
          },
          onDone: () => {
            // Stream finalized & persisted on backend
          },
        });
      } catch (err) {
        if (err.name !== 'AbortError') {
          setBanner({
            type: 'error',
            text: err.message || 'Could not generate a response right now.',
          });
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last?.role === 'assistant' && !last.content) {
              return prev.slice(0, -1);
            }
            return prev;
          });
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [activeProjectId, isStreaming, selectedPdf]
  );

  const handleSolvePastPaper = useCallback(
    async (file, instructions = '') => {
      if (!activeProjectId || isStreaming || !file) return;
      const cleanedInstructions = (instructions || '').trim();
      const userBubble = cleanedInstructions
        ? `📝 Past Paper: ${file.name}\n${cleanedInstructions}`
        : `📝 Past Paper: ${file.name}`;

      setBanner(null);
      setIsStreaming(true);

      setMessages((prev) => [
        ...prev,
        { role: 'user', content: userBubble },
        { role: 'assistant', content: '', sources: [] },
      ]);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        await streamSolvePastPaper(activeProjectId, file, cleanedInstructions, {
          signal: controller.signal,
          onToken: (token) => {
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last.role === 'assistant') {
                next[next.length - 1] = {
                  ...last,
                  content: (last.content || '') + token,
                };
              }
              return next;
            });
          },
          onSources: (sources) => {
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last.role === 'assistant') {
                next[next.length - 1] = { ...last, sources };
              }
              return next;
            });
          },
          onError: (errMsg) => {
            setBanner({ type: 'error', text: errMsg });
            setMessages((prev) => {
              // Remove empty assistant placeholder and unsaved past-paper bubble on error
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -2);
              }
              return prev;
            });
          },
          onDone: () => {},
        });
      } catch (err) {
        if (err.name !== 'AbortError') {
          setBanner({
            type: 'error',
            text: err.message || 'Could not solve the past paper right now.',
          });
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last?.role === 'assistant' && !last.content) {
              return prev.slice(0, -2);
            }
            return prev;
          });
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [activeProjectId, isStreaming, selectedPdf]
  );

  const activePdfCount = activeProject?.pdfs?.length ?? 0;
  const hasCustomRules = Boolean(activeProject?.custom_rules?.trim());

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#212121] text-[#ECECEC]">
      {/* Collapsible Left Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onCollapse={() => setSidebarOpen(false)}
        projects={projects}
        activeProject={activeProject}
        selectedPdf={selectedPdf}
        onSelectPdf={(filename) => setSelectedPdf(filename)}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          setSelectedPdf(null);
          setBanner(null);
        }}
        onOpenNewProject={() => setNewProjectModalOpen(true)}
        onRequestDeleteProject={(project) => setProjectToDelete(project)}
        onUploadPdfs={handleUploadPdfs}
        onRemovePdf={handleRemovePdf}
        isUploading={isUploading}
        removingFilename={removingFilename}
        hasMessages={messages.length > 0}
        onClearChat={handleClearChat}
        isStreaming={isStreaming}
      />

      {/* Main Canvas */}
      <main className="flex min-w-0 flex-1 flex-col bg-[#212121]">
        {/* Minimal Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between px-4">
          <div className="flex min-w-0 items-center gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                aria-label="Open sidebar"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
              >
                <PanelLeftOpen className="h-[18px] w-[18px]" />
              </button>
            )}

            {activeProject && (
              <>
                <div className="inline-flex min-w-0 items-center gap-2 rounded-full border border-white/[0.08] bg-[#1B1B1B] px-3 py-1 text-xs font-medium text-[#ECECEC]">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[#9B9B9B]" />
                  <span className="max-w-[140px] truncate sm:max-w-[180px]">
                    {activeProject.name}
                  </span>
                  <span className="text-[#9B9B9B]">·</span>
                  {selectedPdf ? (
                    <span className="inline-flex min-w-0 items-center gap-1 text-[#22D3EE]">
                      <FileText className="h-3 w-3 shrink-0" />
                      <span
                        className="max-w-[150px] truncate sm:max-w-[230px]"
                        title={selectedPdf}
                      >
                        {selectedPdf}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedPdf(null)}
                        title="Switch back to All PDFs"
                        aria-label="Clear single PDF filter"
                        className="ml-0.5 rounded-full p-0.5 text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ) : (
                    <span className="shrink-0 text-[#9B9B9B]">
                      {formatPdfBadge(activePdfCount)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setRulesModalOpen(true)}
                  title="Project tutor rules"
                  className="relative inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1B1B1B] px-3 py-1 text-xs font-medium text-[#B8B8B8] transition-colors hover:border-white/[0.18] hover:bg-[#2A2A2A] hover:text-[#ECECEC] cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Rules</span>
                  {hasCustomRules && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]"
                      title="Custom rules active"
                    />
                  )}
                </button>
              </>
            )}
          </div>
          <div />
        </header>

        {/* Subtle Dismissible Banner */}
        {banner && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-2">
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                banner.type === 'error'
                  ? 'border-red-500/30 bg-red-500/10 text-red-300'
                  : 'border-white/[0.1] bg-[#2A2A2A] text-[#D4D4D4]'
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{banner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss notification"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Messages or Tailored Empty State */}
        <div className="flex flex-1 flex-col overflow-y-auto">
          {isLoadingProjects || isLoadingChat ? (
            <div className="flex flex-1 items-center justify-center text-[#9B9B9B]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <EmptyState
              projectsCount={projects.length}
              activeProject={activeProject}
              selectedPdf={selectedPdf}
              onOpenNewProject={() => setNewProjectModalOpen(true)}
              onUploadPdfs={handleUploadPdfs}
              isUploading={isUploading}
              onSelectStarterPrompt={handleSendMessage}
            />
          ) : (
            <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-8 pt-2">
              {messages.map((msg, idx) => (
                <MessageItem
                  key={`${activeProjectId}-${idx}-${msg.role}`}
                  message={msg}
                  isStreaming={
                    isStreaming &&
                    idx === messages.length - 1 &&
                    msg.role === 'assistant'
                  }
                />
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Floating ChatGPT-Style Bottom Composer */}
        <ChatComposer
          activeProject={activeProject}
          selectedPdf={selectedPdf}
          onSend={handleSendMessage}
          onAttachPdfs={handleUploadPdfs}
          onOpenPastPaper={() => setPastPaperModalOpen(true)}
          isStreaming={isStreaming}
          isUploading={isUploading}
        />
      </main>

      {/* Modals */}
      <NewProjectModal
        isOpen={newProjectModalOpen}
        onClose={() => setNewProjectModalOpen(false)}
        onCreate={handleCreateProject}
      />

      <ProjectRulesModal
        isOpen={rulesModalOpen}
        project={activeProject}
        defaultRules={defaultRules}
        onClose={() => setRulesModalOpen(false)}
        onSave={handleSaveProjectRules}
      />

      <PastPaperModal
        isOpen={pastPaperModalOpen}
        project={activeProject}
        onClose={() => setPastPaperModalOpen(false)}
        onSolve={handleSolvePastPaper}
      />

      <ConfirmDeleteModal
        project={projectToDelete}
        onClose={() => setProjectToDelete(null)}
        onConfirm={handleDeleteProject}
      />
    </div>
  );
}
