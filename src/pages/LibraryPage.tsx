import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AppRoute, StudyDocument } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import {
  deleteUserDocument,
  fetchUserDocuments,
  saveUploadedDocument
} from '../services/firestoreService.ts';
import {
  cachePdfBlobLocally,
  deleteCachedPdfBlob,
  extractPdfContent,
  formatFileSize
} from '../services/pdfService.ts';
import { Icon } from '../components/Icon.tsx';

export interface LibraryPageProps {
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [dragging, setDragging] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadStatus, setUploadStatus] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const list = await fetchUserDocuments(user.uid);
      setDocuments(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load PDFs.', 'warn');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleFile = async (file: File) => {
    if (!user || uploading) return;
    setUploadError(null);
    setUploading(true);
    setUploadProgress(5);
    setUploadStatus(`Reading "${file.name}" (${formatFileSize(file.size)})...`);

    try {
      const { extracted, buffer } = await extractPdfContent(file, (page, total) => {
        const pct = Math.round((page / total) * 80);
        setUploadProgress(pct);
        setUploadStatus(`Extracting text from page ${page} of ${total}...`);
      });

      setUploadProgress(90);
      setUploadStatus(`Saving ${extracted.chunks.length} indexed chunks to your library...`);

      const savedDoc = await saveUploadedDocument(user.uid, extracted);
      await cachePdfBlobLocally(savedDoc.id, buffer);

      setDocuments((prev) => [savedDoc, ...prev]);
      setUploadProgress(100);
      setUploadStatus('');
      showToast(`Uploaded "${savedDoc.title}" (${savedDoc.pageCount} pages)!`, 'success');
      onNavigate('/document', { docId: savedDoc.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not process this PDF file.';
      setUploadError(message);
      setUploadStatus('');
      showToast(message, 'warn');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDeleteDoc = async (docItem: StudyDocument) => {
    if (!user) return;
    try {
      await deleteUserDocument(user.uid, docItem.id);
      await deleteCachedPdfBlob(docItem.id);
      setDocuments((prev) => prev.filter((item) => item.id !== docItem.id));
      showToast(`Removed "${docItem.title}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove document.', 'warn');
    }
  };

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>PDF Study Library</h1>
          <p className="header-subtitle">
            Upload lecture notes or textbooks to generate flashcards and quizzes grounded strictly in
            your document.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/dashboard')}
          >
            <Icon name="arrow-left" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>

      <div className="library-layout">
        <section className="surface-panel">
          <h2>Upload a PDF Document</h2>
          <div
            className={`dropzone${dragging ? ' is-dragging' : ''}${uploading ? ' is-busy' : ''}`}
            role="button"
            tabIndex={0}
            aria-label="Upload PDF by clicking or dropping a file"
            onClick={() => {
              if (!uploading) fileInputRef.current?.click();
            }}
            onKeyDown={(e) => {
              if (!uploading && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (uploading) return;
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handleFile(dropped);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                if (chosen) void handleFile(chosen);
              }}
            />
            <Icon name="upload" className="dropzone-icon" />
            <h3>{uploading ? 'Processing PDF...' : 'Drag & drop your PDF here'}</h3>
            <p className="helper-text">
              Or click to browse from your device · PDF files up to 25 MB
            </p>
          </div>

          {uploading && (
            <div className="progress-box" aria-live="polite">
              <div className="progress-row">
                <span>{uploadStatus}</span>
                <strong className="tabular-nums">{uploadProgress}%</strong>
              </div>
              <progress className="progress-bar" value={uploadProgress} max={100} />
            </div>
          )}

          {uploadError && (
            <div className="inline-alert inline-alert--warn" role="alert">
              <span>{uploadError}</span>
            </div>
          )}
        </section>

        <section className="surface-panel">
          <div className="section-head">
            <h2>Your Uploaded PDFs</h2>
            <span className="muted-meta tabular-nums">
              {documents.length} {documents.length === 1 ? 'document' : 'documents'}
            </span>
          </div>

          {loading ? (
            <div className="loading-card">
              <Icon name="rotate" className="spin" />
              <span>Loading documents...</span>
            </div>
          ) : documents.length === 0 ? (
            <div className="empty-state">
              <Icon name="file-pdf" />
              <h3>No PDFs uploaded yet</h3>
              <p>
                Drop a PDF on the left to extract its pages and unlock source-verified flashcards
                and quizzes.
              </p>
            </div>
          ) : (
            <div className="doc-grid">
              {documents.map((docItem) => (
                <article key={docItem.id} className="course-00 doc-card">
                  <a
                    className="course-link"
                    href={`/document?docId=${encodeURIComponent(docItem.id)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/document', { docId: docItem.id });
                    }}
                  >
                    <h3>{docItem.title}</h3>
                    <p className="notes">
                      {docItem.summaryExcerpt || docItem.fileName}
                    </p>
                    <div className="course-meta-line tabular-nums">
                      <span>{docItem.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatFileSize(docItem.fileSize)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {docItem.pageCount} {docItem.pageCount === 1 ? 'page' : 'pages'}
                      </span>
                    </div>
                  </a>

                  <div className="course-card-controls">
                    <button
                      type="button"
                      className="btn btn-compact"
                      onClick={() => onNavigate('/document', { docId: docItem.id })}
                    >
                      <Icon name="sparkles" />
                      <span>Generate</span>
                    </button>
                    <button
                      type="button"
                      className="del-butt"
                      aria-label={`Remove ${docItem.title}`}
                      title="Remove PDF"
                      onClick={() => void handleDeleteDoc(docItem)}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
};
