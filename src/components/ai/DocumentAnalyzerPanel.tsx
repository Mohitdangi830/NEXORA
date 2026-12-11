import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileText, Trash2, Sparkles, Send, CheckCircle2, Table } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';

interface StructuredDocExtract {
  documentType?: string;
  summary?: string;
  keyPoints?: string[];
  entities?: string[];
  metrics?: Array<{ label: string; value: string }>;
  actionItems?: string[];
  importantDates?: string[];
}

interface SavedDocAnalysis {
  id: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  mode: string;
  prompt: string;
  reply: string;
  structuredData: StructuredDocExtract | null;
  createdAt: string;
}

const ACCEPTED_EXTENSIONS = '.pdf,.docx,.xlsx,.pptx,.csv,.txt';
const EXTENSION_MIME_FALLBACK: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
};

function resolveDocMime(file: File): string {
  if (file.type && Object.values(EXTENSION_MIME_FALLBACK).includes(file.type)) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  for (const [ext, mime] of Object.entries(EXTENSION_MIME_FALLBACK)) {
    if (lower.endsWith(ext)) return mime;
  }
  return file.type || '';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DocumentAnalyzerPanel: React.FC = () => {
  const { activeWorkspaceId, user, pushToast } = useNexora();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64: string;
  } | null>(null);

  const [mode, setMode] = useState<'summary' | 'extract' | 'qa'>('summary');
  const [prompt, setPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);

  const [resultText, setResultText] = useState('');
  const [structured, setStructured] = useState<StructuredDocExtract | null>(null);
  const [qaThread, setQaThread] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [followUpInput, setFollowUpInput] = useState('');

  const [savedAnalyses, setSavedAnalyses] = useState<SavedDocAnalysis[]>([]);

  const loadHistory = async () => {
    if (!activeWorkspaceId || !user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/doc-analyses?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSavedAnalyses(Array.isArray(data.analyses) ? data.analyses : []);
      }
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    setSavedAnalyses([]);
    setSelectedFile(null);
    setResultText('');
    setStructured(null);
    setQaThread([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    loadHistory();
  }, [activeWorkspaceId, user?.uid]);

  const handleFileChange = (file: File | null) => {
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    const mimeType = resolveDocMime(file);
    if (!Object.values(EXTENSION_MIME_FALLBACK).includes(mimeType)) {
      pushToast('Please select a .pdf, .docx, .xlsx, .pptx, .csv, or .txt file.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      pushToast('File exceeds the 15 MB limit for document analysis.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setSelectedFile({
        name: file.name,
        mimeType,
        size: file.size,
        base64,
      });
      setResultText('');
      setStructured(null);
      setQaThread([]);
    };
    reader.onerror = () => pushToast('Failed to read selected file.', 'error');
    reader.readAsDataURL(file);
  };

  const runAnalysis = async (overrideMode?: 'summary' | 'extract' | 'qa', overridePrompt?: string) => {
    if (!selectedFile || !activeWorkspaceId || !user || analyzing) return;
    const activeMode = overrideMode || mode;
    const activePrompt = (overridePrompt ?? prompt).trim();

    setAnalyzing(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          dataBase64: selectedFile.base64,
          mode: activeMode,
          prompt: activePrompt,
          followUpHistory: activeMode === 'qa' ? qaThread : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Document analysis failed.', 'error');
        return;
      }

      if (activeMode === 'qa' && activePrompt) {
        setQaThread((prev) => [
          ...prev,
          { role: 'user', content: activePrompt },
          { role: 'assistant', content: data.reply || '' },
        ]);
        setFollowUpInput('');
      } else {
        setResultText(data.reply || '');
        setStructured(data.structuredData || null);
      }
      loadHistory();
      pushToast('Document analyzed and saved.', 'success');
    } catch {
      pushToast('Network error analyzing document.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDeleteSaved = async (id: number) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ai/doc-analyses/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        setSavedAnalyses((prev) => prev.filter((item) => item.id !== id));
        pushToast('Saved analysis removed.', 'info');
      }
    } catch {
      pushToast('Unable to delete saved analysis.', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Rail: Saved Document Analyses */}
      <aside className="lg:col-span-3 space-y-3">
        <div className="text-xs font-semibold text-neutral-500">
          Saved Analyses ({savedAnalyses.length})
        </div>
        <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
          {savedAnalyses.length === 0 ? (
            <div className="text-xs text-neutral-500">
              Upload a PDF, Word, Excel, or PowerPoint file to build your analysis library.
            </div>
          ) : (
            savedAnalyses.map((item) => (
              <div
                key={item.id}
                className="group p-2.5 rounded-md border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] flex items-start gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    setResultText(item.reply);
                    setStructured(item.structuredData);
                    setQaThread([]);
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="text-xs font-medium text-neutral-900 dark:text-white truncate">
                    {item.fileName}
                  </div>
                  <div className="text-[11px] font-mono text-neutral-500 mt-0.5">
                    {item.mode} · {formatBytes(item.fileSize)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSaved(item.id)}
                  className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer shrink-0"
                  aria-label="Delete saved analysis"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Analyzer Stage */}
      <div className="lg:col-span-9 space-y-5">
        <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Upload Document for Gemini Analysis
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Supports PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, and TXT up to 15 MB.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_EXTENSIONS}
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#262C3C] bg-neutral-50 dark:bg-[#0E1117] hover:border-[var(--accent)] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Choose File
            </button>
          </div>

          {selectedFile && (
            <div className="p-3 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#262C3C] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span className="font-medium text-neutral-900 dark:text-white truncate">
                  {selectedFile.name}
                </span>
                <span className="font-mono text-neutral-500">({formatBytes(selectedFile.size)})</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="text-neutral-500 hover:text-red-500 cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'summary', label: 'Summarize Key Points' },
                { id: 'extract', label: 'Extract Structured Data' },
                { id: 'qa', label: 'Ask Specific Question' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-3 py-1.5 text-xs rounded-md border cursor-pointer ${
                  mode === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-neutral-900 dark:text-white font-medium'
                    : 'border-neutral-200 dark:border-[#222633] text-neutral-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                mode === 'qa'
                  ? 'Ask a grounded question about this file...'
                  : 'Optional focus (e.g. highlight deadlines, financial figures, or technical risks)...'
              }
              className="flex-1 px-3.5 py-2 text-sm rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              disabled={!selectedFile || analyzing || (mode === 'qa' && !prompt.trim())}
              onClick={() => runAnalysis()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {analyzing ? 'Analyzing...' : 'Analyze Document'}
            </button>
          </div>
        </div>

        {/* Structured Extraction Results */}
        {structured && (
          <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                <Table className="w-4 h-4 text-[var(--accent)]" />
                <span>Structured Extraction</span>
              </div>
              {structured.documentType && (
                <span className="text-[11px] font-mono text-neutral-500">{structured.documentType}</span>
              )}
            </div>

            {structured.summary && (
              <p className="text-sm text-neutral-700 dark:text-neutral-200 leading-relaxed">
                {structured.summary}
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {structured.keyPoints && structured.keyPoints.length > 0 && (
                <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] space-y-2">
                  <div className="text-xs font-semibold text-neutral-500">Key Takeaways</div>
                  <ul className="space-y-1.5 text-xs text-neutral-700 dark:text-neutral-200 list-disc pl-4">
                    {structured.keyPoints.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>
              )}

              {structured.metrics && structured.metrics.length > 0 && (
                <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] space-y-2">
                  <div className="text-xs font-semibold text-neutral-500">Extracted Metrics</div>
                  <div className="space-y-1.5">
                    {structured.metrics.map((m, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-neutral-500">{m.label}</span>
                        <span className="font-mono font-medium text-neutral-900 dark:text-white">
                          {m.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {structured.actionItems && structured.actionItems.length > 0 && (
                <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] space-y-2">
                  <div className="text-xs font-semibold text-neutral-500">Action Items</div>
                  <ul className="space-y-1.5 text-xs text-neutral-700 dark:text-neutral-200">
                    {structured.actionItems.map((act, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{act}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {((structured.entities && structured.entities.length > 0) ||
                (structured.importantDates && structured.importantDates.length > 0)) && (
                <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-200 dark:border-[#222633] space-y-2">
                  <div className="text-xs font-semibold text-neutral-500">Entities &amp; Dates</div>
                  {structured.entities && structured.entities.length > 0 && (
                    <div className="text-xs text-neutral-700 dark:text-neutral-200">
                      <strong className="text-neutral-500 font-medium">Entities:</strong>{' '}
                      {structured.entities.join(', ')}
                    </div>
                  )}
                  {structured.importantDates && structured.importantDates.length > 0 && (
                    <div className="text-xs text-neutral-700 dark:text-neutral-200">
                      <strong className="text-neutral-500 font-medium">Dates:</strong>{' '}
                      {structured.importantDates.join(', ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Narrative Summary Result */}
        {resultText && !structured && (
          <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-2">
            <div className="text-xs font-semibold text-neutral-500">Document Analysis Result</div>
            <div className="text-sm text-neutral-800 dark:text-neutral-100 whitespace-pre-wrap leading-relaxed">
              {resultText}
            </div>
          </div>
        )}

        {/* Grounded Follow-up Q&A */}
        {selectedFile && (resultText || structured || qaThread.length > 0) && (
          <div className="rounded-lg border border-neutral-200 dark:border-[#222633] bg-white dark:bg-[#12151C] p-5 space-y-3">
            <div className="text-xs font-semibold text-neutral-500">
              Grounded Follow-up Questions on {selectedFile.name}
            </div>
            {qaThread.length > 0 && (
              <div className="space-y-3 max-h-72 overflow-y-auto">
                {qaThread.map((m, idx) => (
                  <div key={idx} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                    <div
                      className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user'
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-neutral-100 dark:bg-[#181C26] text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-[#262C3C]'
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!followUpInput.trim()) return;
                runAnalysis('qa', followUpInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                placeholder="Ask a follow-up question grounded in this file..."
                className="flex-1 px-3 py-2 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C]"
              />
              <button
                type="submit"
                disabled={analyzing || !followUpInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Ask
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
