import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AiGenerateMode,
  AppRoute,
  DocumentChunk,
  StudyDocument
} from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { requestAiGeneration } from '../services/aiService.ts';
import {
  createDeckWithCards,
  createQuizWithQuestions,
  deleteUserDocument,
  fetchDocumentById,
  fetchDocumentChunks
} from '../services/firestoreService.ts';
import {
  deleteCachedPdfBlob,
  formatFileSize,
  loadCachedPdfBlob,
  renderPdfPageToCanvas
} from '../services/pdfService.ts';
import { Icon } from '../components/Icon.tsx';

export interface DocumentPageProps {
  docId: string;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

export const DocumentPage: React.FC<DocumentPageProps> = ({ docId, onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [documentMeta, setDocumentMeta] = useState<StudyDocument | null>(null);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mode, setMode] = useState<AiGenerateMode>('flashcards');
  const [count, setCount] = useState<number>(8);
  const [focusTopic, setFocusTopic] = useState<string>('');
  const [deckTitle, setDeckTitle] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [skippedNote, setSkippedNote] = useState<string | null>(null);

  const loadDocument = useCallback(async () => {
    if (!user || !docId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [meta, loadedChunks, cachedBlob] = await Promise.all([
        fetchDocumentById(user.uid, docId),
        fetchDocumentChunks(user.uid, docId),
        loadCachedPdfBlob(docId)
      ]);
      setDocumentMeta(meta);
      setChunks(loadedChunks);
      setPdfBuffer(cachedBlob);
      if (meta) {
        setDeckTitle(meta.title);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load document.');
    } finally {
      setLoading(false);
    }
  }, [user, docId]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    if (!pdfBuffer || !canvasRef.current || !documentMeta) return;
    void renderPdfPageToCanvas(pdfBuffer, previewPage, canvasRef.current).catch(() => {});
  }, [pdfBuffer, previewPage, documentMeta]);

  const handleGenerate = async () => {
    if (!user || !documentMeta || chunks.length === 0 || generating) return;
    setGenerating(true);
    setGenError(null);
    setSkippedNote(null);

    try {
      const response = await requestAiGeneration({
        mode,
        sourceKind: 'pdf',
        count,
        title: deckTitle.trim() || documentMeta.title,
        focusTopic: focusTopic.trim() || undefined,
        chunks: chunks.map((chunk) => ({
          chunkIndex: chunk.chunkIndex,
          startPage: chunk.startPage,
          endPage: chunk.endPage,
          text: chunk.text
        }))
      });

      if (response.skippedNote) {
        setSkippedNote(response.skippedNote);
      }

      if (mode === 'flashcards' && response.flashcards) {
        const createdDeck = await createDeckWithCards(user.uid, {
          courseName: deckTitle.trim() || documentMeta.title,
          note: `Grounded in PDF: ${documentMeta.fileName}`,
          sourceType: 'pdf',
          sourceDocumentId: documentMeta.id,
          sourceDocumentTitle: documentMeta.title,
          cards: response.flashcards
        });
        showToast(
          `Generated ${createdDeck.cardCount} grounded flashcards!`,
          'success'
        );
        onNavigate('/flashcards', { deckId: createdDeck.id });
        return;
      }

      if (mode === 'quiz' && response.questions) {
        const createdQuiz = await createQuizWithQuestions(user.uid, {
          title: `${deckTitle.trim() || documentMeta.title} Quiz`,
          sourceType: 'pdf',
          sourceDocumentId: documentMeta.id,
          sourceDocumentTitle: documentMeta.title,
          questions: response.questions
        });
        showToast(
          `Generated ${createdQuiz.questionCount}-question grounded quiz!`,
          'success'
        );
        onNavigate('/quiz', { quizId: createdQuiz.id });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation failed.';
      setGenError(msg);
      showToast(msg, 'warn');
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async () => {
    if (!user || !documentMeta) return;
    try {
      await deleteUserDocument(user.uid, documentMeta.id);
      await deleteCachedPdfBlob(documentMeta.id);
      showToast(`Deleted "${documentMeta.title}"`);
      onNavigate('/library');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete document.', 'warn');
    }
  };

  if (loading) {
    return (
      <div className="loading-card">
        <Icon name="rotate" className="spin" />
        <span>Loading document workbench...</span>
      </div>
    );
  }

  if (loadError || !documentMeta) {
    return (
      <div className="empty-state">
        <Icon name="face-frown" />
        <h2>Document not found</h2>
        <p>{loadError || 'This PDF may have been deleted from your library.'}</p>
        <button
          type="button"
          className="btn"
          onClick={() => onNavigate('/library')}
        >
          <Icon name="arrow-left" />
          <span>Back to PDF Library</span>
        </button>
      </div>
    );
  }

  const activeChunk =
    chunks.find((c) => previewPage >= c.startPage && previewPage <= c.endPage) || chunks[0];

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>{documentMeta.title}</h1>
          <p className="header-subtitle tabular-nums">
            {documentMeta.fileName} · {formatFileSize(documentMeta.fileSize)} ·{' '}
            {documentMeta.pageCount} {documentMeta.pageCount === 1 ? 'page' : 'pages'} ·{' '}
            {documentMeta.chunkCount} {documentMeta.chunkCount === 1 ? 'chunk' : 'chunks'}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/library')}
          >
            <Icon name="arrow-left" />
            <span>PDF Library</span>
          </button>
          <button
            type="button"
            className="del-butt"
            aria-label={`Delete ${documentMeta.title}`}
            title="Delete PDF"
            onClick={() => void handleDelete()}
          >
            <Icon name="trash" />
          </button>
        </div>
      </div>

      <div className="workbench-grid">
        <section className="surface-panel">
          <div className="section-head">
            <h2>Source Preview</h2>
            <div className="pager-controls">
              <button
                type="button"
                className="nav-pill"
                disabled={previewPage <= 1}
                onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
              >
                <Icon name="arrow-left" />
                <span>Prev</span>
              </button>
              <span className="muted-meta tabular-nums">
                Page {previewPage} of {documentMeta.pageCount}
              </span>
              <button
                type="button"
                className="nav-pill"
                disabled={previewPage >= documentMeta.pageCount}
                onClick={() => setPreviewPage((p) => Math.min(documentMeta.pageCount, p + 1))}
              >
                <span>Next</span>
                <Icon name="arrow-right" />
              </button>
            </div>
          </div>

          {pdfBuffer ? (
            <div className="pdf-canvas-frame">
              <canvas ref={canvasRef} className="pdf-canvas" />
            </div>
          ) : (
            <div className="pdf-text-reader">
              <p className="helper-text">
                Showing extracted text (upload from this browser to render visual pages):
              </p>
              <pre className="extracted-pre">
                {activeChunk?.text || documentMeta.summaryExcerpt || 'No text preview available.'}
              </pre>
            </div>
          )}
        </section>

        <section className="surface-panel">
          <h2>Generate from this PDF</h2>
          <p className="helper-text">
            Strictly source-grounded: Gemini answers exclusively from the pages in this PDF,
            cites page numbers, and skips unsupported questions instead of guessing.
          </p>

          <div className="segmented-tabs" role="tablist" aria-label="Generation output type">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'flashcards'}
              className={`seg-tab${mode === 'flashcards' ? ' is-active' : ''}`}
              onClick={() => setMode('flashcards')}
            >
              <Icon name="layer-group" />
              <span>Flashcards</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'quiz'}
              className={`seg-tab${mode === 'quiz' ? ' is-active' : ''}`}
              onClick={() => setMode('quiz')}
            >
              <Icon name="clipboard-check" />
              <span>Multiple-Choice Quiz</span>
            </button>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="pdf-gen-title">
              {mode === 'flashcards' ? 'Deck Title' : 'Quiz Title'}
            </label>
            <input
              id="pdf-gen-title"
              type="text"
              value={deckTitle}
              maxLength={140}
              onChange={(e) => setDeckTitle(e.target.value)}
              placeholder="e.g. Biology Chapter 4"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="pdf-gen-count">
              Number of {mode === 'flashcards' ? 'Flashcards' : 'Questions'}
            </label>
            <select
              id="pdf-gen-count"
              className="select-input"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              <option value={5}>5 items</option>
              <option value={8}>8 items</option>
              <option value={10}>10 items</option>
              <option value={15}>15 items</option>
              <option value={20}>20 items</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="pdf-gen-focus">
              Focus Section or Keyword (optional)
            </label>
            <input
              id="pdf-gen-focus"
              type="text"
              value={focusTopic}
              maxLength={120}
              onChange={(e) => setFocusTopic(e.target.value)}
              placeholder="e.g. Krebs cycle, key definitions, formulas..."
            />
          </div>

          {genError && (
            <div className="inline-alert inline-alert--warn" role="alert">
              <span>{genError}</span>
              <button type="button" className="btn btn-compact" onClick={() => void handleGenerate()}>
                Retry
              </button>
            </div>
          )}

          {skippedNote && (
            <div className="inline-alert" role="status">
              <span>{skippedNote}</span>
            </div>
          )}

          <button
            type="button"
            className="add btn-full"
            disabled={generating || chunks.length === 0}
            onClick={() => void handleGenerate()}
          >
            <Icon name={generating ? 'rotate' : 'sparkles'} className={generating ? 'spin' : ''} />
            <span>
              {generating
                ? `Generating ${mode === 'flashcards' ? 'flashcards' : 'quiz'} from PDF...`
                : `Generate Grounded ${mode === 'flashcards' ? 'Flashcards' : 'Quiz'}`}
            </span>
          </button>
        </section>
      </div>
    </>
  );
};
