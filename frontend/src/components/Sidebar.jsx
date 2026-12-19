import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Layers,
  Loader2,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  SquarePen,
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
  chatsByProject,
  expandedProjects,
  onToggleExpandProject,
  activeProject,
  activeChatId,
  selectedPdf,
  onSelectPdf,
  onOpenProjectHome,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onOpenNewProject,
  onRenameProject,
  onRequestDeleteProject,
  onUploadPdfs,
  onRemovePdf,
  isUploading,
  removingFilename,
}) {
  const fileInputRef = useRef(null);
  const projectMenuRef = useRef(null);
  const projectMenuTriggerRef = useRef(null);
  const projectRenameInputRef = useRef(null);
  const [editingChat, setEditingChat] = useState(null); // { projectId, chatId }
  const [editingTitle, setEditingTitle] = useState('');
  const [projectMenu, setProjectMenu] = useState(null); // { project, top, left }
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [editingProjectName, setEditingProjectName] = useState('');

  useEffect(() => {
    if (!isOpen && projectMenu) {
      setProjectMenu(null);
    }
  }, [isOpen, projectMenu]);

  useEffect(() => {
    if (!projectMenu) return;
    const handleOutsideClick = (e) => {
      const clickedInsideMenu = projectMenuRef.current?.contains(e.target);
      const clickedTrigger = projectMenuTriggerRef.current?.contains(e.target);
      if (!clickedInsideMenu && !clickedTrigger) {
        setProjectMenu(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setProjectMenu(null);
      }
    };
    const handleViewportChange = () => {
      setProjectMenu(null);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [projectMenu]);

  useEffect(() => {
    if (!editingProjectId) return;
    const input = projectRenameInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingProjectId]);

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      onUploadPdfs(files);
    }
  };

  const toggleProjectMenu = (e, project) => {
    e.stopPropagation();
    if (projectMenu?.project?.id === project.id) {
      setProjectMenu(null);
      projectMenuTriggerRef.current = null;
      return;
    }

    const triggerEl = e.currentTarget;
    projectMenuTriggerRef.current = triggerEl;
    const rect = triggerEl.getBoundingClientRect();
    const menuWidth = 148;
    const menuHeight = 84;
    const left = Math.max(
      8,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= menuHeight + 8
        ? rect.bottom + 6
        : Math.max(8, rect.top - menuHeight - 6);

    setProjectMenu({ project, top, left });
  };

  const startProjectRename = (project) => {
    setProjectMenu(null);
    projectMenuTriggerRef.current = null;
    setEditingProjectId(project.id);
    setEditingProjectName(project.name || '');
  };

  const cancelProjectRename = () => {
    setEditingProjectId(null);
    setEditingProjectName('');
  };

  const commitProjectRename = async (project) => {
    if (!editingProjectId || editingProjectId !== project.id) return;
    const trimmed = editingProjectName.trim();
    setEditingProjectId(null);
    setEditingProjectName('');
    if (!trimmed || trimmed === project.name) return;
    await onRenameProject?.(project.id, trimmed);
  };

  const startRename = (projectId, chat) => {
    setEditingChat({ projectId, chatId: chat.id });
    setEditingTitle(chat.title || '');
  };

  const commitRename = async () => {
    if (!editingChat) return;
    const { projectId, chatId } = editingChat;
    const trimmed = editingTitle.trim();
    setEditingChat(null);
    if (!trimmed) return;
    await onRenameChat(projectId, chatId, trimmed);
  };

  return (
    <aside
      className={`flex h-full shrink-0 flex-col border-r border-white/[0.08] bg-[#171717] transition-all duration-200 ease-out overflow-hidden ${
        isOpen
          ? 'w-[268px] opacity-100'
          : 'w-0 opacity-0 border-r-0 pointer-events-none'
      }`}
      aria-label="Workspace sidebar"
    >
      <div className="flex h-full w-[268px] flex-col">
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

        {/* Scrollable Projects (with nested Chats) & Active Project Files */}
        <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-5">
          {/* Projects + Nested Chats */}
          <section>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9B9B9B]">
              Projects
            </div>

            {projects.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[#9B9B9B]">
                No projects yet. Create one to organize your PDFs.
              </p>
            ) : (
              <ul className="space-y-1">
                {projects.map((project) => {
                  const isProjectActive = activeProject?.id === project.id;
                  const isProjectHomeActive = isProjectActive && activeChatId === null;
                  const isExpanded = Boolean(expandedProjects[project.id]);
                  const projectChats = chatsByProject[project.id] || [];
                  const isRenamingProject = editingProjectId === project.id;
                  const isMenuOpen = projectMenu?.project?.id === project.id;

                  return (
                    <li key={project.id}>
                      {/* Project Row */}
                      <div
                        className={`group relative flex items-center rounded-lg transition-colors ${
                          isProjectHomeActive
                            ? 'bg-[#2F2F2F] text-[#ECECEC]'
                            : isProjectActive
                              ? 'bg-[#212121] text-[#ECECEC]'
                              : 'text-[#C8C8C8] hover:bg-[#212121] hover:text-[#ECECEC]'
                        }`}
                      >
                        {/* Expand / collapse chevron */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleExpandProject(project.id);
                          }}
                          aria-label={isExpanded ? 'Collapse chats' : 'Expand chats'}
                          className="flex h-8 w-6 shrink-0 items-center justify-center pl-1 text-[#8A8A8A] hover:text-[#ECECEC] cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>

                        {isRenamingProject ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitProjectRename(project);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1 py-1 pr-1.5"
                          >
                            <Folder className="h-4 w-4 shrink-0 text-[#22D3EE]" />
                            <input
                              ref={projectRenameInputRef}
                              type="text"
                              autoFocus
                              maxLength={120}
                              value={editingProjectName}
                              onChange={(e) => setEditingProjectName(e.target.value)}
                              onBlur={cancelProjectRename}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelProjectRename();
                                }
                              }}
                              aria-label="Rename project"
                              className="min-w-0 flex-1 rounded-md border border-[#22D3EE]/50 bg-[#131314] px-2 py-0.5 text-sm text-[#ECECEC] focus:outline-none"
                            />
                            <button
                              type="submit"
                              onMouseDown={(e) => e.preventDefault()}
                              title="Save project name"
                              aria-label="Save project name"
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-emerald-400 hover:bg-white/10 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={cancelProjectRename}
                              title="Cancel rename"
                              aria-label="Cancel rename"
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9B9B9B] hover:bg-white/10 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            {/* Click project name -> open Project Home / New Chat */}
                            <button
                              type="button"
                              onClick={() => onOpenProjectHome(project.id)}
                              className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-14 text-left text-sm cursor-pointer"
                            >
                              <Folder
                                className={`h-4 w-4 shrink-0 ${
                                  isProjectActive ? 'text-[#22D3EE]' : 'text-[#9B9B9B]'
                                }`}
                              />
                              <span
                                className={`truncate ${
                                  isProjectActive ? 'font-medium text-[#ECECEC]' : ''
                                }`}
                                title={project.name}
                              >
                                {project.name}
                              </span>
                            </button>

                            {/* Hover / active action icons: New Chat (SquarePen) + ChatGPT-style ⋯ menu */}
                            <div
                              className={`absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 transition-opacity ${
                                isProjectActive || isMenuOpen
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenProjectHome(project.id);
                                }}
                                title={`New chat in ${project.name}`}
                                aria-label={`New chat in ${project.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded-md text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                              >
                                <SquarePen className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => toggleProjectMenu(e, project)}
                                title={`More options for ${project.name}`}
                                aria-label={`More options for ${project.name}`}
                                aria-expanded={isMenuOpen}
                                aria-haspopup="menu"
                                className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                  isMenuOpen
                                    ? 'bg-white/15 text-[#ECECEC]'
                                    : 'text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC]'
                                }`}
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>

                      {/* Nested Chats underneath expanded project */}
                      {isExpanded && (
                        <ul className="ml-3.5 mt-0.5 space-y-0.5 border-l border-white/[0.08] pl-2.5">
                          {projectChats.length === 0 ? (
                            <li className="px-2 py-1 text-[11px] text-[#7A7A7A]">
                              No chats yet
                            </li>
                          ) : (
                            projectChats.map((chat) => {
                              const isChatActive =
                                isProjectActive && activeChatId === chat.id;
                              const isEditing =
                                editingChat?.projectId === project.id &&
                                editingChat?.chatId === chat.id;

                              return (
                                <li key={chat.id} className="group/chat relative">
                                  {isEditing ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        commitRename();
                                      }}
                                      className="flex items-center gap-1 py-0.5"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        maxLength={120}
                                        value={editingTitle}
                                        onChange={(e) => setEditingTitle(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Escape') setEditingChat(null);
                                        }}
                                        className="min-w-0 flex-1 rounded-md border border-white/[0.2] bg-[#131314] px-2 py-1 text-xs text-[#ECECEC] focus:outline-none"
                                      />
                                      <button
                                        type="submit"
                                        aria-label="Save title"
                                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-emerald-400 hover:bg-white/10 cursor-pointer"
                                      >
                                        <Check className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingChat(null)}
                                        aria-label="Cancel rename"
                                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9B9B9B] hover:bg-white/10 cursor-pointer"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </form>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => onSelectChat(project.id, chat.id)}
                                        className={`flex w-full items-center rounded-lg py-1.5 pl-2 pr-12 text-left text-[13px] transition-colors cursor-pointer ${
                                          isChatActive
                                            ? 'bg-[#2F2F2F] font-medium text-[#ECECEC]'
                                            : 'text-[#B4B4B4] hover:bg-[#212121] hover:text-[#ECECEC]'
                                        }`}
                                      >
                                        <span className="truncate" title={chat.title}>
                                          {chat.title}
                                        </span>
                                      </button>

                                      <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/chat:opacity-100 focus-within:opacity-100">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            startRename(project.id, chat);
                                          }}
                                          title="Rename chat"
                                          aria-label="Rename chat"
                                          className="flex h-6 w-6 items-center justify-center rounded-md text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
                                        >
                                          <Pencil className="h-3 w-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onDeleteChat(project.id, chat.id);
                                          }}
                                          title="Delete chat"
                                          aria-label="Delete chat"
                                          className="flex h-6 w-6 items-center justify-center rounded-md text-[#9B9B9B] hover:bg-white/10 hover:text-red-400 cursor-pointer"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </li>
                              );
                            })
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Active Project Files (Always Accessible for Single-PDF Filtering) */}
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
                      <Loader2 className="h-3 w-3 animate-spin text-[#22D3EE]" />
                      <span title="Indexing PDFs (including scanned pages)...">
                        Indexing…
                      </span>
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

        {/* Bottom Minimal Branding */}
        <div className="shrink-0 border-t border-white/[0.08] px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-[#7A7A7A]">
            <span>DocMind</span>
            <span>LMS AI Assistant</span>
          </div>
        </div>
      </div>

      {/* Portaled Project Action Menu (never clipped or overlapped by sidebar rows) */}
      {projectMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={projectMenuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${projectMenu.top}px`,
              left: `${projectMenu.left}px`,
              backgroundColor: '#1c1c22',
              zIndex: 9999,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-[148px] rounded-xl border border-white/[0.14] bg-[#1c1c22] p-1.5 shadow-2xl ring-1 ring-black/60"
          >
            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                e.stopPropagation();
                startProjectRename(projectMenu.project);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#ECECEC] transition-colors hover:bg-white/[0.10] cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5 text-[#9B9B9B]" />
              <span>Rename</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                e.stopPropagation();
                const targetProject = projectMenu.project;
                setProjectMenu(null);
                projectMenuTriggerRef.current = null;
                onRequestDeleteProject(targetProject);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-red-400 transition-colors hover:bg-red-500/15 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}
    </aside>
  );
}
