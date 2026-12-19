import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  Folder,
  Loader2,
  PanelLeftOpen,
  SlidersHorizontal,
  SquarePen,
  X,
} from 'lucide-react';
import {
  createChat,
  createProject,
  deleteChat,
  deleteProject,
  getChat,
  getDefaultRules,
  listChats,
  listProjects,
  removeProjectPdf,
  renameChat,
  renameProject,
  streamChatMessage,
  streamSolvePastPaperInChat,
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
import PdfViewerPanel from './components/PdfViewerPanel';
import ProjectHome from './components/ProjectHome';
import Sidebar from './components/Sidebar';

function formatPdfBadge(count) {
  if (count === 0) return 'No PDFs';
  return count === 1 ? '1 PDF' : `${count} PDFs`;
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [projects, setProjects] = useState([]);
  const [chatsByProject, setChatsByProject] = useState({});
  const [expandedProjects, setExpandedProjects] = useState({});
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [activeChatId, setActiveChatId] = useState(null); // null => Project Home / New Chat View
  const [selectedPdf, setSelectedPdf] = useState(null);
  const [defaultRules, setDefaultRules] = useState([]);
  const [messages, setMessages] = useState([]);

  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [removingFilename, setRemovingFilename] = useState(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [banner, setBanner] = useState(null);

  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [pastPaperModalOpen, setPastPaperModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState(null);
  const [pdfViewer, setPdfViewer] = useState(null); // { filename, page, snippet, clickCounter }

  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);
  // Skip refetching chat messages right after we freshly create a chat and start streaming into it
  const skipNextChatFetchRef = useRef(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  const activeProjectChats = useMemo(
    () => (activeProjectId ? chatsByProject[activeProjectId] || [] : []),
    [chatsByProject, activeProjectId]
  );

  const activeChatTitle = useMemo(() => {
    if (!activeChatId) return '';
    return activeProjectChats.find((c) => c.id === activeChatId)?.title || '';
  }, [activeProjectChats, activeChatId]);

  // Smooth auto-scroll inside active chat view
  useEffect(() => {
    if (activeChatId) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isStreaming, activeChatId]);

  // Initial load: projects, nested chats for each project, and read-only default rules
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [projectList, rules] = await Promise.all([
          listProjects(),
          getDefaultRules().catch(() => []),
        ]);
        if (cancelled) return;

        setProjects(projectList);
        setDefaultRules(Array.isArray(rules) ? rules : []);

        const chatEntries = await Promise.all(
          projectList.map(async (proj) => {
            try {
              const chats = await listChats(proj.id);
              return [proj.id, Array.isArray(chats) ? chats : []];
            } catch {
              return [proj.id, []];
            }
          })
        );
        if (cancelled) return;

        setChatsByProject(Object.fromEntries(chatEntries));
        if (projectList.length > 0) {
          const firstId = projectList[0].id;
          setActiveProjectId(firstId);
          setActiveChatId(null); // Open Project Home cleanly on launch
          setExpandedProjects({ [firstId]: true });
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

  // Load messages when activeChatId changes (unless we just created it for live streaming)
  useEffect(() => {
    if (!activeProjectId || !activeChatId) {
      setMessages([]);
      setIsLoadingChat(false);
      return;
    }

    if (skipNextChatFetchRef.current === activeChatId) {
      skipNextChatFetchRef.current = null;
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
    }

    let cancelled = false;
    setIsLoadingChat(true);
    (async () => {
      try {
        const chatData = await getChat(activeProjectId, activeChatId);
        if (!cancelled) {
          setMessages(Array.isArray(chatData?.messages) ? chatData.messages : []);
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
  }, [activeProjectId, activeChatId]);

  const abortActiveStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  }, []);

  // Explicit Stop Generating button handler: aborts cleanly without error banners
  const handleStopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  }, []);

  const handleToggleExpandProject = useCallback((projectId) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [projectId]: !prev[projectId],
    }));
  }, []);

  const handleOpenCitation = useCallback(({ filename, page, snippet = '' }) => {
    if (!filename) return;
    setPdfViewer((prev) => ({
      filename,
      page: Math.max(1, Number(page) || 1),
      snippet: snippet || '',
      clickCounter: (prev?.clickCounter || 0) + 1,
    }));
    // Auto-collapse left sidebar on narrower viewports so chat + PDF stay roomy
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setSidebarOpen(false);
    }
  }, []);

  const handleOpenProjectHome = useCallback(
    (projectId) => {
      abortActiveStream();
      if (projectId !== activeProjectId) {
        setSelectedPdf(null);
        setPdfViewer(null);
      }
      setActiveProjectId(projectId);
      setActiveChatId(null);
      setMessages([]);
      setExpandedProjects((prev) => ({ ...prev, [projectId]: true }));
      setBanner(null);
    },
    [activeProjectId, abortActiveStream]
  );

  const handleSelectChat = useCallback(
    (projectId, chatId) => {
      if (projectId === activeProjectId && chatId === activeChatId) return;
      abortActiveStream();
      if (projectId !== activeProjectId) {
        setSelectedPdf(null);
        setPdfViewer(null);
      }
      setActiveProjectId(projectId);
      setActiveChatId(chatId);
      setExpandedProjects((prev) => ({ ...prev, [projectId]: true }));
      setBanner(null);
    },
    [activeProjectId, activeChatId, abortActiveStream]
  );

  const handleCreateProject = useCallback(
    async (name) => {
      abortActiveStream();
      const created = await createProject(name);
      setProjects((prev) => [created, ...prev]);
      setChatsByProject((prev) => ({ ...prev, [created.id]: [] }));
      setExpandedProjects((prev) => ({ ...prev, [created.id]: true }));
      setActiveProjectId(created.id);
      setActiveChatId(null);
      setSelectedPdf(null);
      setMessages([]);
      setBanner(null);
    },
    [abortActiveStream]
  );

  const handleRenameProject = useCallback(async (projectId, newName) => {
    try {
      const updated = await renameProject(projectId, newName);
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, ...updated } : p))
      );
      setBanner(null);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }, []);

  const handleDeleteProject = useCallback(
    async (projectId) => {
      try {
        abortActiveStream();
        await deleteProject(projectId);
        setProjects((prev) => {
          const remaining = prev.filter((p) => p.id !== projectId);
          if (activeProjectId === projectId) {
            const nextId = remaining.length > 0 ? remaining[0].id : null;
            setActiveProjectId(nextId);
            setActiveChatId(null);
            setSelectedPdf(null);
            setMessages([]);
            if (nextId) {
              setExpandedProjects((exp) => ({ ...exp, [nextId]: true }));
            }
          }
          return remaining;
        });
        setChatsByProject((prev) => {
          const next = { ...prev };
          delete next[projectId];
          return next;
        });
        setBanner(null);
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      }
    },
    [activeProjectId, abortActiveStream]
  );

  const handleRenameChat = useCallback(async (projectId, chatId, newTitle) => {
    try {
      const updated = await renameChat(projectId, chatId, newTitle);
      setChatsByProject((prev) => ({
        ...prev,
        [projectId]: (prev[projectId] || []).map((c) =>
          c.id === chatId ? { ...c, title: updated.title } : c
        ),
      }));
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }, []);

  const handleDeleteChat = useCallback(
    async (projectId, chatId) => {
      try {
        if (projectId === activeProjectId && chatId === activeChatId) {
          abortActiveStream();
          setActiveChatId(null);
          setMessages([]);
        }
        await deleteChat(projectId, chatId);
        setChatsByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] || []).filter((c) => c.id !== chatId),
        }));
        setBanner(null);
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      }
    },
    [activeProjectId, activeChatId, abortActiveStream]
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
        setPdfViewer((prev) => (prev?.filename === filename ? null : prev));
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

  // Helper to update a chat's title/timestamp/position in sidebar immediately
  const bumpChatInSidebar = useCallback((projectId, chatId, patch = {}) => {
    setChatsByProject((prev) => {
      const list = prev[projectId] || [];
      const existing = list.find((c) => c.id === chatId);
      if (!existing) return prev;
      const updated = {
        ...existing,
        ...patch,
        updated_at: new Date().toISOString(),
      };
      return {
        ...prev,
        [projectId]: [updated, ...list.filter((c) => c.id !== chatId)],
      };
    });
  }, []);

  const ensureTargetChat = useCallback(
    async (projectId) => {
      if (activeChatId) return { chatId: activeChatId, createdNew: false };
      const created = await createChat(projectId, 'New Chat');
      const summary = {
        id: created.id,
        title: created.title,
        created_at: created.created_at,
        updated_at: created.updated_at,
        message_count: 0,
      };
      skipNextChatFetchRef.current = created.id;
      setChatsByProject((prev) => ({
        ...prev,
        [projectId]: [summary, ...(prev[projectId] || [])],
      }));
      setExpandedProjects((prev) => ({ ...prev, [projectId]: true }));
      setActiveChatId(created.id);
      return { chatId: created.id, createdNew: true };
    },
    [activeChatId]
  );

  const cleanupOrphanChat = useCallback(async (projectId, chatId) => {
    try {
      await deleteChat(projectId, chatId);
    } catch {
      // Ignore cleanup failures
    }
    setChatsByProject((prev) => ({
      ...prev,
      [projectId]: (prev[projectId] || []).filter((c) => c.id !== chatId),
    }));
    setActiveChatId((current) => (current === chatId ? null : current));
    setMessages([]);
  }, []);

  const handleSendMessage = useCallback(
    async (question) => {
      if (!activeProjectId || isStreaming) return;
      const cleaned = question.trim();
      if (!cleaned) return;

      setBanner(null);
      setIsStreaming(true);

      let targetChatId;
      let createdNew = false;
      try {
        const res = await ensureTargetChat(activeProjectId);
        targetChatId = res.chatId;
        createdNew = res.createdNew;
      } catch (err) {
        setBanner({ type: 'error', text: err.message || 'Could not start chat.' });
        setIsStreaming(false);
        return;
      }

      setMessages((prev) => [
        ...prev,
        { role: 'user', content: cleaned },
        { role: 'assistant', content: '', sources: [] },
      ]);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      let receivedAnyToken = false;

      try {
        await streamChatMessage(activeProjectId, targetChatId, cleaned, {
          selectedPdf,
          signal: controller.signal,
          onToken: (token) => {
            receivedAnyToken = true;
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
          onTitle: (newTitle) => {
            bumpChatInSidebar(activeProjectId, targetChatId, { title: newTitle });
          },
          onError: (errMsg) => {
            setBanner({ type: 'error', text: errMsg });
            if (createdNew && !receivedAnyToken) {
              cleanupOrphanChat(activeProjectId, targetChatId);
            } else {
              setMessages((prev) => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant' && !last.content) {
                  return prev.slice(0, -1);
                }
                return prev;
              });
            }
          },
          onDone: () => {
            bumpChatInSidebar(activeProjectId, targetChatId);
          },
        });
      } catch (err) {
        if (err.name === 'AbortError') {
          if (receivedAnyToken) {
            // Keep cleanly streamed partial answer with subtle "(Stopped)" label
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                next[next.length - 1] = {
                  ...last,
                  statusText: undefined,
                  stopped: true,
                };
              }
              return next;
            });
          } else if (createdNew) {
            await cleanupOrphanChat(activeProjectId, targetChatId);
          } else {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -1);
              }
              return prev;
            });
          }
        } else {
          setBanner({
            type: 'error',
            text: err.message || 'Could not generate a response right now.',
          });
          if (createdNew && !receivedAnyToken) {
            await cleanupOrphanChat(activeProjectId, targetChatId);
          } else {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -1);
              }
              return prev;
            });
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [
      activeProjectId,
      isStreaming,
      selectedPdf,
      ensureTargetChat,
      bumpChatInSidebar,
      cleanupOrphanChat,
    ]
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

      let targetChatId;
      let createdNew = false;
      try {
        const res = await ensureTargetChat(activeProjectId);
        targetChatId = res.chatId;
        createdNew = res.createdNew;
      } catch (err) {
        setBanner({ type: 'error', text: err.message || 'Could not start chat.' });
        setIsStreaming(false);
        return;
      }

      setMessages((prev) => [
        ...prev,
        { role: 'user', content: userBubble },
        {
          role: 'assistant',
          content: '',
          sources: [],
          statusText: 'Reading past paper & searching your lecture notes…',
        },
      ]);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      let receivedAnyToken = false;

      try {
        await streamSolvePastPaperInChat(
          activeProjectId,
          targetChatId,
          file,
          cleanedInstructions,
          {
            signal: controller.signal,
            onStatus: (statusMsg) => {
              setMessages((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const last = next[next.length - 1];
                if (last.role === 'assistant' && !last.content) {
                  next[next.length - 1] = { ...last, statusText: statusMsg };
                }
                return next;
              });
            },
            onToken: (token) => {
              receivedAnyToken = true;
              setMessages((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const last = next[next.length - 1];
                if (last.role === 'assistant') {
                  next[next.length - 1] = {
                    ...last,
                    statusText: undefined,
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
            onTitle: (newTitle) => {
              bumpChatInSidebar(activeProjectId, targetChatId, { title: newTitle });
            },
            onError: (errMsg) => {
              setBanner({ type: 'error', text: errMsg });
              if (createdNew && !receivedAnyToken) {
                cleanupOrphanChat(activeProjectId, targetChatId);
              } else {
                setMessages((prev) => {
                  const last = prev[prev.length - 1];
                  if (last?.role === 'assistant' && !last.content) {
                    return prev.slice(0, -2);
                  }
                  return prev;
                });
              }
            },
            onDone: () => {
              bumpChatInSidebar(activeProjectId, targetChatId);
            },
          }
        );
      } catch (err) {
        if (err.name === 'AbortError') {
          if (receivedAnyToken) {
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                next[next.length - 1] = {
                  ...last,
                  statusText: undefined,
                  stopped: true,
                };
              }
              return next;
            });
          } else if (createdNew) {
            await cleanupOrphanChat(activeProjectId, targetChatId);
          } else {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -2);
              }
              return prev;
            });
          }
        } else {
          setBanner({
            type: 'error',
            text: err.message || 'Could not solve the past paper right now.',
          });
          if (createdNew && !receivedAnyToken) {
            await cleanupOrphanChat(activeProjectId, targetChatId);
          } else {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && !last.content) {
                return prev.slice(0, -2);
              }
              return prev;
            });
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [
      activeProjectId,
      isStreaming,
      ensureTargetChat,
      bumpChatInSidebar,
      cleanupOrphanChat,
    ]
  );

  const activePdfCount = activeProject?.pdfs?.length ?? 0;
  const hasCustomRules = Boolean(activeProject?.custom_rules?.trim());
  const isInActiveChat = Boolean(activeProject && activeChatId);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#212121] text-[#ECECEC]">
      {/* Collapsible Left Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onCollapse={() => setSidebarOpen(false)}
        projects={projects}
        chatsByProject={chatsByProject}
        expandedProjects={expandedProjects}
        onToggleExpandProject={handleToggleExpandProject}
        activeProject={activeProject}
        activeChatId={activeChatId}
        selectedPdf={selectedPdf}
        onSelectPdf={(filename) => setSelectedPdf(filename)}
        onOpenProjectHome={handleOpenProjectHome}
        onSelectChat={handleSelectChat}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onOpenNewProject={() => setNewProjectModalOpen(true)}
        onRenameProject={handleRenameProject}
        onRequestDeleteProject={(project) => setProjectToDelete(project)}
        onUploadPdfs={handleUploadPdfs}
        onRemovePdf={handleRemovePdf}
        isUploading={isUploading}
        removingFilename={removingFilename}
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
                {/* In Active Chat View: show clickable project pill to return to Project Home */}
                {isInActiveChat && (
                  <button
                    type="button"
                    onClick={() => handleOpenProjectHome(activeProject.id)}
                    title={`Back to ${activeProject.name} home`}
                    className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1B1B1B] px-3 py-1 text-xs font-medium text-[#ECECEC] transition-colors hover:border-white/[0.18] hover:bg-[#2A2A2A] cursor-pointer"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" />
                    <span className="max-w-[140px] truncate sm:max-w-[180px]">
                      {activeProject.name}
                    </span>
                  </button>
                )}

                {/* Active PDF Scope Pill */}
                {(selectedPdf || isInActiveChat) && (
                  <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1B1B1B] px-3 py-1 text-xs font-medium">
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
                )}

                {/* Rules Button */}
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

          {/* Right Top Bar Action: Quick "+ New Chat" when inside an active chat */}
          <div className="flex items-center gap-1.5">
            {isInActiveChat && (
              <button
                type="button"
                onClick={() => handleOpenProjectHome(activeProject.id)}
                title={`New chat in ${activeProject.name}`}
                aria-label="Start new chat"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC] cursor-pointer"
              >
                <SquarePen className="h-4 w-4" />
                <span className="hidden sm:inline">New Chat</span>
              </button>
            )}
          </div>
        </header>

        {/* Subtle Uploading Progress Banner */}
        {isUploading && activeChatId && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-2">
            <div className="flex items-center gap-2 rounded-xl border border-[#22D3EE]/25 bg-[#1B1B1B] px-3.5 py-2 text-xs text-[#C8C8C8]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
              <span>Indexing PDFs (including scanned pages)…</span>
            </div>
          </div>
        )}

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

        {/* Main Content Switch: Loading | No Projects | Project Home | Active Chat Thread */}
        {isLoadingProjects ? (
          <div className="flex flex-1 items-center justify-center text-[#9B9B9B]">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !activeProject ? (
          <EmptyState
            projectsCount={projects.length}
            activeProject={null}
            selectedPdf={null}
            onOpenNewProject={() => setNewProjectModalOpen(true)}
            onUploadPdfs={handleUploadPdfs}
            isUploading={isUploading}
            onSelectStarterPrompt={handleSendMessage}
          />
        ) : !activeChatId ? (
          /* View A: Project Home / New Chat View */
          <ProjectHome
            project={activeProject}
            chats={activeProjectChats}
            selectedPdf={selectedPdf}
            onSelectPdf={(filename) => setSelectedPdf(filename)}
            onSelectChat={handleSelectChat}
            onRenameChat={handleRenameChat}
            onDeleteChat={handleDeleteChat}
            onSendMessage={handleSendMessage}
            onStopStreaming={handleStopStreaming}
            onUploadPdfs={handleUploadPdfs}
            onRemovePdf={handleRemovePdf}
            onOpenPastPaper={() => setPastPaperModalOpen(true)}
            isUploading={isUploading}
            removingFilename={removingFilename}
            isStreaming={isStreaming}
          />
        ) : (
          /* View B: Active Chat Thread View */
          <>
            <div className="flex flex-1 flex-col overflow-y-auto">
              {isLoadingChat ? (
                <div className="flex flex-1 items-center justify-center text-[#9B9B9B]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : (
                <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-8 pt-2">
                  {messages.map((msg, idx) => (
                    <MessageItem
                      key={`${activeChatId}-${idx}-${msg.role}`}
                      message={msg}
                      isStreaming={
                        isStreaming &&
                        idx === messages.length - 1 &&
                        msg.role === 'assistant'
                      }
                      isAnyStreaming={isStreaming}
                      onOpenCitation={handleOpenCitation}
                      onSendFollowUp={handleSendMessage}
                      chatTitle={activeChatTitle}
                      projectName={activeProject?.name || ''}
                    />
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <ChatComposer
              variant="bottom"
              activeProject={activeProject}
              selectedPdf={selectedPdf}
              onSend={handleSendMessage}
              onStop={handleStopStreaming}
              onAttachPdfs={handleUploadPdfs}
              onOpenPastPaper={() => setPastPaperModalOpen(true)}
              isStreaming={isStreaming}
              isUploading={isUploading}
            />
          </>
        )}
      </main>

      {/* NotebookLM-Style Right Side PDF Viewer Panel */}
      {pdfViewer && activeProject && (
        <PdfViewerPanel
          projectId={activeProject.id}
          citation={pdfViewer}
          onClose={() => setPdfViewer(null)}
        />
      )}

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
