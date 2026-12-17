import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, Loader2, Trash2, X } from 'lucide-react';

export function NewProjectModal({ isOpen, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setError('');
      setSubmitting(false);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a project name.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onCreate(trimmed);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#232323] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2F2F2F] text-[#ECECEC]">
              <FolderPlus className="h-4 w-4" />
            </div>
            <h2
              id="new-project-title"
              className="text-base font-semibold text-[#ECECEC]"
            >
              Create new project
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9B9B9B] hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[#9B9B9B]">
          Keep PDFs and chat history organized in a dedicated workspace for each subject.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="project-name-input"
              className="mb-1.5 block text-xs font-medium text-[#C8C8C8]"
            >
              Project name
            </label>
            <input
              id="project-name-input"
              ref={inputRef}
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Multimedia, XML, Machine Learning"
              className="w-full rounded-xl border border-white/[0.1] bg-[#171717] px-3.5 py-2.5 text-sm text-[#ECECEC] placeholder-[#7A7A7A] focus:border-white/[0.28] focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-medium text-[#C8C8C8] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ECECEC] px-4 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-white disabled:opacity-45 cursor-pointer"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Create project</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ConfirmDeleteModal({ project, onClose, onConfirm }) {
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!project) return;
    setDeleting(false);
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !deleting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project, deleting, onClose]);

  if (!project) return null;

  const handleConfirm = async () => {
    setDeleting(true);
    try {
      await onConfirm(project.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 backdrop-blur-[2px]"
      onClick={() => !deleting && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-project-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#232323] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
            <Trash2 className="h-4 w-4" />
          </div>
          <h2
            id="delete-project-title"
            className="text-base font-semibold text-[#ECECEC]"
          >
            Delete project?
          </h2>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[#9B9B9B]">
          This will permanently delete{' '}
          <span className="font-medium text-[#ECECEC]">{project.name}</span> along
          with its uploaded PDFs and chat history.
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="rounded-full px-4 py-2 text-xs font-medium text-[#C8C8C8] transition-colors hover:bg-white/10 hover:text-[#ECECEC] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-full bg-red-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-50 cursor-pointer"
          >
            {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Delete</span>
          </button>
        </div>
      </div>
    </div>
  );
}
