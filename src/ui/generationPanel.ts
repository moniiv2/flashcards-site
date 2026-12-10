import { icon } from '../../icons.ts';
import type {
  DifficultyLevel,
  GeneratedFlashcardItem,
  GeneratedQuizItem,
  GenerateStudyRequest,
  GenerateStudyResponse,
  PdfDocumentRecord,
  StudyDeck,
  StudyMode
} from '../types.ts';
import {
  listDocuments,
  getDocumentById,
  saveDeck,
  createId,
  updatePrefs
} from '../services/storageService.ts';
import { generateFromPdf } from '../services/aiService.ts';
import { formatFileSize } from '../services/pdfService.ts';
import { escapeHtml, showToast } from './states.ts';
import { openPdfPreviewModal } from './pdfPreviewModal.ts';

export interface GenerationPanelOptions {
  initialDocId?: string | null;
  defaultMode?: StudyMode;
  lockMode?: boolean;
  allowTextSource?: boolean;
  onSaved?: ((deck: StudyDeck) => void) | null;
}

export interface GenerationPanelHandle {
  setDoc(docId: string): void;
}

export async function mountGenerationPanel(
  container: HTMLElement | null,
  {
    initialDocId = null,
    defaultMode = 'flashcards',
    lockMode = false,
    allowTextSource = false,
    onSaved = null
  }: GenerationPanelOptions = {}
): Promise<GenerationPanelHandle> {
  if (!container) {
    return { setDoc() {} };
  }
  const host = container;

  const docs = await listDocuments();
  let selectedDocId = initialDocId || docs[0]?.id || '';
  let initializedDocId = '';
  let sourceMode: 'pdf' | 'notes' = docs.length > 0 || initialDocId ? 'pdf' : 'notes';
  let notesTitle = '';
  let notesText = '';
  let mode: StudyMode = defaultMode;
  let difficulty: DifficultyLevel = 'medium';
  let count = 8;
  let topic = '';
  let startPage = 1;
  let endPage = 1;
  let showAdvanced = false;
  let abortController: AbortController | null = null;
  let generatedResult: GenerateStudyResponse | null = null;
  let generationError = '';
  let isGenerating = false;

  async function render(): Promise<void> {
    if (docs.length === 0 && !allowTextSource) {
      host.innerHTML = '';
      return;
    }

    if (sourceMode === 'pdf' && docs.length === 0 && allowTextSource) {
      sourceMode = 'notes';
    }

    const activeDoc: PdfDocumentRecord | null =
      sourceMode === 'pdf' && selectedDocId ? await getDocumentById(selectedDocId) : null;

    if (activeDoc) {
      if (initializedDocId !== activeDoc.id) {
        initializedDocId = activeDoc.id;
        startPage = 1;
        endPage = activeDoc.pageCount || 1;
      } else {
        const maxPages = activeDoc.pageCount || 1;
        startPage = Math.max(1, Math.min(Number(startPage) || 1, maxPages));
        endPage = Math.max(startPage, Math.min(Number(endPage) || maxPages, maxPages));
      }
    }

    const sourceLabel = sourceMode === 'pdf' ? activeDoc?.name || 'Uploaded PDF' : notesTitle.trim() || 'Study Notes';

    host.innerHTML = `
      <div class="stack-md">
        <div class="card">
          <div class="card-header">
            <div>
              <h3>Generate ${mode === 'quiz' ? 'Quiz' : 'Flashcards'}</h3>
              <p class="muted" style="font-size: 0.9rem">Create ${mode === 'quiz' ? 'practice questions' : 'flashcards'} grounded in your ${sourceMode === 'pdf' ? 'uploaded PDF' : 'study notes'}.</p>
            </div>
            <div class="row-wrap">
              ${
                activeDoc
                  ? `<button type="button" class="btn btn--sm js-gen-preview">
                      ${icon('eye')}<span>Preview PDF</span>
                    </button>`
                  : `<a href="upload.html" class="btn btn--sm">
                      ${icon('upload')}<span>Upload PDF</span>
                    </a>`
              }
            </div>
          </div>

          <div class="bento-grid">
            ${
              allowTextSource
                ? `
              <div class="field bento-span-12">
                <span class="field-label">Source</span>
                <div class="segmented" style="max-width: 360px">
                  <button type="button" class="segmented-option js-source-opt ${sourceMode === 'pdf' ? 'is-active' : ''}" data-val="pdf" ${docs.length === 0 ? 'disabled' : ''}>
                    <span>Uploaded PDF (${docs.length})</span>
                  </button>
                  <button type="button" class="segmented-option js-source-opt ${sourceMode === 'notes' ? 'is-active' : ''}" data-val="notes">
                    <span>Paste Notes</span>
                  </button>
                </div>
              </div>
            `
                : ''
            }

            ${
              sourceMode === 'pdf'
                ? `
              <div class="field bento-span-12">
                <label class="field-label" for="gen-doc-select">PDF Document</label>
                <select id="gen-doc-select" class="select js-gen-doc">
                  ${docs
                    .map(
                      (d) => `<option value="${escapeHtml(d.id)}" ${d.id === selectedDocId ? 'selected' : ''}>
                        ${escapeHtml(d.name)} (${d.pageCount} pages · ${formatFileSize(d.size)})
                      </option>`
                    )
                    .join('')}
                </select>
              </div>
            `
                : `
              <div class="field bento-span-12">
                <label class="field-label" for="gen-notes-title">Deck Title (optional)</label>
                <input
                  id="gen-notes-title"
                  type="text"
                  class="input js-notes-title"
                  placeholder="e.g. Biology Chapter 4 Notes"
                  value="${escapeHtml(notesTitle)}"
                  maxlength="120"
                />
              </div>
              <div class="field bento-span-12">
                <label class="field-label" for="gen-notes-text">Study Notes / Excerpt</label>
                <textarea
                  id="gen-notes-text"
                  class="textarea js-notes-text"
                  rows="5"
                  placeholder="Paste your lecture notes, definitions, or textbook excerpt here (at least a few sentences)..."
                >${escapeHtml(notesText)}</textarea>
              </div>
            `
            }

            ${
              lockMode
                ? ''
                : `
              <div class="field bento-span-4">
                <span class="field-label">Mode</span>
                <div class="segmented">
                  <button type="button" class="segmented-option js-mode-opt ${mode === 'flashcards' ? 'is-active' : ''}" data-val="flashcards" aria-pressed="${mode === 'flashcards'}">
                    <span>Flashcards</span>
                  </button>
                  <button type="button" class="segmented-option js-mode-opt ${mode === 'quiz' ? 'is-active' : ''}" data-val="quiz" aria-pressed="${mode === 'quiz'}">
                    <span>Quiz</span>
                  </button>
                </div>
              </div>
            `
            }

            <div class="field ${lockMode ? 'bento-span-6' : 'bento-span-4'}">
              <span class="field-label">Difficulty</span>
              <div class="segmented">
                ${(['easy', 'medium', 'hard'] as const)
                  .map(
                    (lvl) => `<button type="button" class="segmented-option js-diff-opt ${difficulty === lvl ? 'is-active' : ''}" data-val="${lvl}" aria-pressed="${difficulty === lvl}">
                      ${lvl[0].toUpperCase() + lvl.slice(1)}
                    </button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="field ${lockMode ? 'bento-span-6' : 'bento-span-4'}">
              <label class="field-label" for="gen-count">Count</label>
              <select id="gen-count" class="select js-gen-count">
                ${[5, 8, 10, 15, 20]
                  .map((n) => `<option value="${n}" ${count === n ? 'selected' : ''}>${n} ${mode === 'quiz' ? 'questions' : 'cards'}</option>`)
                  .join('')}
              </select>
            </div>
          </div>

          ${
            sourceMode === 'pdf'
              ? `
            <div>
              <button type="button" class="btn btn--sm btn--ghost js-toggle-adv">
                ${icon('sliders')}
                <span>${showAdvanced ? 'Hide page range & topic' : 'Page range & topic (optional)'}</span>
              </button>
            </div>
          `
              : ''
          }

          ${
            sourceMode === 'pdf' && showAdvanced
              ? `
            <div class="bento-grid" style="padding-top: 0.25rem">
              <div class="field bento-span-3">
                <label class="field-label" for="gen-start-page">From Page</label>
                <input id="gen-start-page" type="number" min="1" max="${activeDoc?.pageCount || 1}" class="input js-start-page" value="${startPage}" />
              </div>

              <div class="field bento-span-3">
                <label class="field-label" for="gen-end-page">To Page</label>
                <input id="gen-end-page" type="number" min="1" max="${activeDoc?.pageCount || 1}" class="input js-end-page" value="${endPage}" />
              </div>

              <div class="field bento-span-6">
                <label class="field-label" for="gen-topic">Topic Focus</label>
                <input id="gen-topic" type="text" class="input js-gen-topic" placeholder="e.g. Chapter 3 or key terms" value="${escapeHtml(topic)}" />
              </div>

              ${
                activeDoc?.sections?.length
                  ? `<div class="row-wrap bento-span-12">
                      ${activeDoc.sections
                        .slice(0, 6)
                        .map(
                          (sec) => `<button type="button" class="btn btn--sm js-sec-chip" data-title="${escapeHtml(sec.title)}" data-page="${sec.pageNumber || ''}">
                            ${escapeHtml(sec.title)}${sec.pageNumber ? ` (p.${sec.pageNumber})` : ''}
                          </button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
            </div>`
              : ''
          }

          <div class="row-between" style="padding-top: 0.25rem">
            <span class="field-hint">${
              sourceMode === 'pdf'
                ? `Pages ${startPage}–${endPage} · Strictly grounded in your PDF`
                : 'Strictly grounded in your pasted study notes'
            }</span>
            <div class="row-wrap">
              ${
                isGenerating
                  ? `<button type="button" class="btn btn--danger js-cancel-gen">${icon('xmark')}<span>Cancel</span></button>`
                  : ''
              }
              <button type="button" class="btn btn--primary js-run-gen" ${isGenerating ? 'disabled' : ''}>
                ${icon('wand-magic-sparkles')}
                <span>${isGenerating ? 'Generating...' : generatedResult ? 'Regenerate' : `Generate ${mode === 'quiz' ? 'Quiz' : 'Flashcards'}`}</span>
              </button>
            </div>
          </div>

          ${
            isGenerating
              ? `<div class="alert alert--info" role="status">
                  <div class="spinner" aria-hidden="true"></div>
                  <div>
                    <strong>Generating ${mode === 'quiz' ? 'quiz' : 'flashcards'}...</strong>
                    <div>${
                      sourceMode === 'pdf'
                        ? `Reading pages ${startPage}–${endPage} of ${escapeHtml(activeDoc?.name || '')}.`
                        : `Analyzing your notes (${escapeHtml(sourceLabel)}).`
                    }</div>
                  </div>
                </div>`
              : ''
          }

          ${
            generationError
              ? `<div class="alert alert--danger" role="alert">
                  ${icon('triangle-exclamation')}
                  <div>
                    <strong>Generation Error</strong>
                    <div>${escapeHtml(generationError)}</div>
                  </div>
                </div>`
              : ''
          }
        </div>

        ${renderGeneratedReviewHtml(sourceLabel)}
      </div>
    `;

    wireEvents(activeDoc);
  }

  function renderGeneratedReviewHtml(sourceLabel: string): string {
    if (!generatedResult || !Array.isArray(generatedResult.items)) return '';

    const items = generatedResult.items;
    if (items.length === 0) {
      return `
        <div class="alert alert--warning">
          ${icon('triangle-exclamation')}
          <div>
            <strong>Not enough content found</strong>
            <div>${escapeHtml(generatedResult.reason || 'The selected source did not contain enough text to generate study items.')}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h3>Generated ${items.length} ${mode === 'quiz' ? 'Questions' : 'Flashcards'}</h3>
            <div class="meta-line"><span>From ${escapeHtml(sourceLabel)}</span></div>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn js-run-gen-again">${icon('rotate')}<span>Regenerate</span></button>
            <button type="button" class="btn btn--primary js-save-study">
              ${icon('play')}
              <span>Save &amp; Study</span>
            </button>
          </div>
        </div>

        <div class="divider-list">
          ${items
            .map((rawItem, idx) => {
              if (mode === 'quiz') {
                const item = rawItem as GeneratedQuizItem;
                return `
                  <div class="list-row" style="flex-direction: column; align-items: stretch; gap: 0.45rem; padding: 1rem 0">
                    <div class="row-between">
                      <strong>Q${idx + 1}. ${escapeHtml(item.question)}</strong>
                      ${sourceMode === 'pdf' && item.sourcePage ? `<span class="meta-line mono">Page ${item.sourcePage}</span>` : ''}
                    </div>
                    <div class="field-hint">
                      Answer: ${escapeHtml(item.options?.[item.correctIndex] || '')}
                    </div>
                  </div>
                `;
              }
              const cardItem = rawItem as GeneratedFlashcardItem;
              return `
                <div class="list-row" style="flex-direction: column; align-items: stretch; gap: 0.3rem; padding: 0.9rem 0">
                  <div class="row-between">
                    <strong>${idx + 1}. ${escapeHtml(cardItem.question)}</strong>
                    ${sourceMode === 'pdf' && cardItem.sourcePage ? `<span class="meta-line mono">Page ${cardItem.sourcePage}</span>` : ''}
                  </div>
                  <div class="muted">${escapeHtml(cardItem.answer)}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  function wireEvents(activeDoc: PdfDocumentRecord | null): void {
    host.querySelectorAll<HTMLButtonElement>('.js-source-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        sourceMode = btn.dataset.val === 'pdf' ? 'pdf' : 'notes';
        generatedResult = null;
        generationError = '';
        render();
      });
    });

    host.querySelector<HTMLSelectElement>('.js-gen-doc')?.addEventListener('change', (e) => {
      selectedDocId = (e.currentTarget as HTMLSelectElement).value;
      initializedDocId = '';
      generatedResult = null;
      generationError = '';
      render();
    });

    host.querySelector<HTMLInputElement>('.js-notes-title')?.addEventListener('input', (e) => {
      notesTitle = (e.currentTarget as HTMLInputElement).value;
    });

    host.querySelector<HTMLTextAreaElement>('.js-notes-text')?.addEventListener('input', (e) => {
      notesText = (e.currentTarget as HTMLTextAreaElement).value;
    });

    host.querySelector('.js-gen-preview')?.addEventListener('click', () => {
      if (selectedDocId) openPdfPreviewModal(selectedDocId);
    });

    host.querySelectorAll<HTMLButtonElement>('.js-mode-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.val === 'quiz' ? 'quiz' : 'flashcards';
        generatedResult = null;
        render();
      });
    });

    host.querySelectorAll<HTMLButtonElement>('.js-diff-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        difficulty = val === 'easy' || val === 'hard' ? val : 'medium';
        render();
      });
    });

    host.querySelector<HTMLSelectElement>('.js-gen-count')?.addEventListener('change', (e) => {
      count = Number((e.currentTarget as HTMLSelectElement).value);
    });

    host.querySelector('.js-toggle-adv')?.addEventListener('click', () => {
      showAdvanced = !showAdvanced;
      render();
    });

    const syncStart = (e: Event) => {
      const target = e.currentTarget as HTMLInputElement;
      startPage = Math.max(1, Math.min(Number(target.value) || 1, activeDoc?.pageCount || 1));
    };
    const syncEnd = (e: Event) => {
      const target = e.currentTarget as HTMLInputElement;
      endPage = Math.max(startPage, Math.min(Number(target.value) || 1, activeDoc?.pageCount || 1));
    };
    host.querySelector('.js-start-page')?.addEventListener('input', syncStart);
    host.querySelector('.js-start-page')?.addEventListener('change', syncStart);
    host.querySelector('.js-end-page')?.addEventListener('input', syncEnd);
    host.querySelector('.js-end-page')?.addEventListener('change', syncEnd);

    host.querySelector<HTMLInputElement>('.js-gen-topic')?.addEventListener('input', (e) => {
      topic = (e.currentTarget as HTMLInputElement).value;
    });

    host.querySelectorAll<HTMLButtonElement>('.js-sec-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        topic = btn.dataset.title || '';
        if (btn.dataset.page) {
          startPage = Number(btn.dataset.page);
          endPage = activeDoc?.pageCount || startPage;
        }
        render();
      });
    });

    const runGeneration = async () => {
      if (sourceMode === 'pdf' && !activeDoc) return;
      if (sourceMode === 'notes' && notesText.trim().length < 40) {
        generationError = 'Please paste at least a couple of sentences of study notes (40+ characters).';
        await render();
        return;
      }

      isGenerating = true;
      generatedResult = null;
      generationError = '';
      abortController = new AbortController();
      await render();

      const payload: GenerateStudyRequest =
        sourceMode === 'pdf' && activeDoc
          ? {
              documentName: activeDoc.name,
              pages: activeDoc.pages,
              mode,
              difficulty,
              count,
              topic,
              startPage,
              endPage
            }
          : {
              documentName: notesTitle.trim() || 'Study Notes',
              pages: [{ pageNumber: 1, text: notesText.trim() }],
              mode,
              difficulty,
              count,
              topic: '',
              startPage: 1,
              endPage: 1
            };

      try {
        const res = await generateFromPdf(payload, { signal: abortController.signal });
        if (!res || !Array.isArray(res.items)) {
          throw new Error('Received an unexpected response from the AI service. Please try again.');
        }
        generatedResult = res;
        if (res.items.length > 0) {
          showToast(`Generated ${res.items.length} ${mode === 'quiz' ? 'questions' : 'flashcards'}!`, 'success');
        }
      } catch (err) {
        generatedResult = null;
        const errObj = err as { code?: string; message?: string } | null;
        if (errObj?.code !== 'CANCELLED') {
          generationError = errObj?.message || 'AI generation failed.';
        }
      } finally {
        isGenerating = false;
        abortController = null;
        await render();
      }
    };

    host.querySelector('.js-run-gen')?.addEventListener('click', runGeneration);
    host.querySelector('.js-run-gen-again')?.addEventListener('click', runGeneration);
    host.querySelector('.js-cancel-gen')?.addEventListener('click', () => {
      abortController?.abort();
    });

    host.querySelector('.js-save-study')?.addEventListener('click', () => {
      if (!generatedResult?.items?.length) return;
      if (sourceMode === 'pdf' && !activeDoc) return;

      const baseTitle =
        sourceMode === 'pdf' && activeDoc
          ? activeDoc.name.replace(/\.pdf$/i, '')
          : notesTitle.trim() || 'Study Notes';
      const deckTitle =
        sourceMode === 'pdf' && topic
          ? `${baseTitle} — ${topic}`
          : `${baseTitle} (${difficulty})`;

      const deck = saveDeck({
        id: createId('deck'),
        title: deckTitle,
        description:
          sourceMode === 'pdf' && activeDoc
            ? `Generated from ${activeDoc.name} (pp. ${startPage}–${endPage})`
            : 'Generated from study notes',
        mode,
        difficulty,
        sourceType: sourceMode === 'pdf' ? 'ai-pdf' : 'ai-notes',
        sourceDocId: sourceMode === 'pdf' && activeDoc ? activeDoc.id : null,
        sourceDocName: sourceMode === 'pdf' && activeDoc ? activeDoc.name : 'Study Notes',
        createdAt: new Date().toISOString(),
        cards:
          mode === 'flashcards'
            ? (generatedResult.items as GeneratedFlashcardItem[]).map((item) => ({
                ...item,
                sourcePage: sourceMode === 'pdf' ? item.sourcePage : null,
                id: createId('card')
              }))
            : [],
        questions:
          mode === 'quiz'
            ? (generatedResult.items as GeneratedQuizItem[]).map((item) => ({
                ...item,
                sourcePage: sourceMode === 'pdf' ? item.sourcePage : null,
                id: createId('q')
              }))
            : []
      });

      updatePrefs({
        lastDeckId: deck.id,
        ...(sourceMode === 'pdf' && activeDoc ? { lastDocId: activeDoc.id } : {})
      });
      showToast('Study set saved!', 'success');

      if (onSaved) {
        onSaved(deck);
      } else {
        window.location.href =
          mode === 'quiz'
            ? `quiz.html?deckId=${encodeURIComponent(deck.id)}`
            : `flashcards.html?deckId=${encodeURIComponent(deck.id)}`;
      }
    });
  }

  await render();
  return {
    setDoc(docId: string) {
      sourceMode = 'pdf';
      selectedDocId = docId;
      initializedDocId = '';
      generatedResult = null;
      generationError = '';
      listDocuments().then((latest) => {
        docs.splice(0, docs.length, ...latest);
        render();
      });
    }
  };
}
