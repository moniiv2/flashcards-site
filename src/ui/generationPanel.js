import { icon } from '../../icons.js';
import { listDocuments, getDocumentById, saveDeck, createId, updatePrefs } from '../services/storageService.js';
import { generateFromPdf } from '../services/aiService.js';
import { formatFileSize } from '../services/pdfService.js';
import { escapeHtml, showToast } from './states.js';
import { openPdfPreviewModal } from './pdfPreviewModal.js';

/**
 * Shared PDF-grounded AI generation panel usable across upload, flashcards, and quiz pages.
 */
export async function mountGenerationPanel(
  container,
  {
    initialDocId = null,
    defaultMode = 'flashcards',
    lockMode = false,
    onSaved = null
  } = {}
) {
  const docs = await listDocuments();
  let selectedDocId = initialDocId || docs[0]?.id || '';
  let mode = defaultMode;
  let difficulty = 'medium';
  let count = 8;
  let topic = '';
  let startPage = 1;
  let endPage = 1;
  let abortController = null;
  let generatedResult = null;
  let generationError = '';
  let isGenerating = false;

  async function render() {
    const activeDoc = selectedDocId ? await getDocumentById(selectedDocId) : null;
    if (activeDoc) {
      if (endPage < startPage || endPage > activeDoc.pageCount || startPage < 1) {
        startPage = 1;
        endPage = activeDoc.pageCount;
      }
      if (endPage === 1 && activeDoc.pageCount > 1 && !generatedResult) {
        endPage = activeDoc.pageCount;
      }
    }

    if (docs.length === 0) {
      container.innerHTML = `
        <div class="state-panel">
          <div class="state-panel__icon">${icon('file-pdf')}</div>
          <h3>Upload a PDF to generate study materials</h3>
          <p class="muted">Select or drag-and-drop a PDF document first so Gemini can generate flashcards or quizzes strictly from your file.</p>
          <a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Go to PDF Upload</span></a>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="stack-md">
        <div class="card">
          <div class="card-header">
            <div>
              <span class="card-eyebrow">Gemini AI · Strictly PDF-Grounded</span>
              <h3>Configure Study Generation</h3>
            </div>
            ${
              activeDoc
                ? `<button type="button" class="btn btn--sm js-gen-preview">
                    ${icon('eye')}<span>Preview PDF</span>
                  </button>`
                : ''
            }
          </div>

          <div class="bento-grid">
            <div class="field bento-span-12">
              <label class="field-label" for="gen-doc-select">Source PDF Document</label>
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

            ${
              lockMode
                ? ''
                : `
              <div class="field bento-span-6">
                <span class="field-label">Learning Mode</span>
                <div class="segmented">
                  <button type="button" class="segmented-option js-mode-opt ${mode === 'flashcards' ? 'is-active' : ''}" data-val="flashcards" aria-pressed="${mode === 'flashcards'}">
                    ${icon('layer-group')}<span>Flashcards</span>
                  </button>
                  <button type="button" class="segmented-option js-mode-opt ${mode === 'quiz' ? 'is-active' : ''}" data-val="quiz" aria-pressed="${mode === 'quiz'}">
                    ${icon('clipboard-check')}<span>Quiz</span>
                  </button>
                </div>
              </div>
            `
            }

            <div class="field ${lockMode ? 'bento-span-6' : 'bento-span-6'}">
              <span class="field-label">Difficulty</span>
              <div class="segmented">
                ${['easy', 'medium', 'hard']
                  .map(
                    (lvl) => `<button type="button" class="segmented-option js-diff-opt ${difficulty === lvl ? 'is-active' : ''}" data-val="${lvl}" aria-pressed="${difficulty === lvl}">
                      ${lvl[0].toUpperCase() + lvl.slice(1)}
                    </button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="field bento-span-4">
              <label class="field-label" for="gen-count">Number of ${mode === 'quiz' ? 'Questions' : 'Cards'}</label>
              <select id="gen-count" class="select js-gen-count">
                ${[5, 8, 10, 15, 20]
                  .map((n) => `<option value="${n}" ${count === n ? 'selected' : ''}>${n} ${mode === 'quiz' ? 'questions' : 'cards'}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="field bento-span-4">
              <label class="field-label" for="gen-start-page">From Page</label>
              <input id="gen-start-page" type="number" min="1" max="${activeDoc?.pageCount || 1}" class="input js-start-page" value="${startPage}" />
            </div>

            <div class="field bento-span-4">
              <label class="field-label" for="gen-end-page">To Page</label>
              <input id="gen-end-page" type="number" min="1" max="${activeDoc?.pageCount || 1}" class="input js-end-page" value="${endPage}" />
            </div>

            <div class="field bento-span-12">
              <label class="field-label" for="gen-topic">
                <span>Topic or Section Focus (optional)</span>
                <span class="field-hint">Only content in the PDF will be used</span>
              </label>
              <input id="gen-topic" type="text" class="input js-gen-topic" placeholder="e.g. Chapter 3, Mitosis, Executive Summary..." value="${escapeHtml(topic)}" />
              ${
                activeDoc?.sections?.length
                  ? `<div class="row-wrap" style="margin-top: 0.35rem">
                      ${activeDoc.sections
                        .slice(0, 6)
                        .map(
                          (sec) => `<button type="button" class="btn btn--sm btn--ghost js-sec-chip" data-title="${escapeHtml(sec.title)}" data-page="${sec.pageNumber || ''}" style="border: 1.5px solid var(--border-subtle)">
                            ${escapeHtml(sec.title)}${sec.pageNumber ? ` (p.${sec.pageNumber})` : ''}
                          </button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
            </div>
          </div>

          <div class="row-between" style="padding-top: 0.4rem">
            <span class="badge badge--success">
              ${icon('shield-halved')}
              <span>Zero outside facts · Page-cited output</span>
            </span>

            <div class="row-wrap">
              ${
                isGenerating
                  ? `<button type="button" class="btn btn--danger js-cancel-gen">${icon('xmark')}<span>Cancel</span></button>`
                  : ''
              }
              <button type="button" class="btn btn--primary btn--lg js-run-gen" ${isGenerating ? 'disabled' : ''}>
                ${icon('wand-magic-sparkles')}
                <span>${isGenerating ? 'Generating with Gemini...' : generatedResult ? 'Regenerate' : `Generate ${mode === 'quiz' ? 'Quiz' : 'Flashcards'}`}</span>
              </button>
            </div>
          </div>

          ${
            isGenerating
              ? `<div class="alert alert--info" role="status">
                  <div class="spinner" aria-hidden="true"></div>
                  <div>
                    <strong>Analyzing "${escapeHtml(activeDoc?.name)}" with Gemini...</strong>
                    <div>Extracting strictly grounded ${mode === 'quiz' ? 'multiple-choice questions' : 'flashcards'} from pages ${startPage}–${endPage}.</div>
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

        ${renderGeneratedReviewHtml(activeDoc)}
      </div>
    `;

    wireEvents(activeDoc);
  }

  function renderGeneratedReviewHtml(activeDoc) {
    if (!generatedResult) return '';

    if (generatedResult.items.length === 0 || generatedResult.insufficientContent && generatedResult.items.length === 0) {
      return `
        <div class="alert alert--warning">
          ${icon('triangle-exclamation')}
          <div>
            <strong>Insufficient PDF Content</strong>
            <div>${escapeHtml(generatedResult.reason || 'The selected pages did not contain enough explicit information to generate grounded questions.')}</div>
          </div>
        </div>
      `;
    }

    const items = generatedResult.items;
    return `
      <div class="card card--subtle">
        <div class="card-header">
          <div>
            <span class="card-eyebrow">Review Grounded Output</span>
            <h3>Generated ${items.length} ${mode === 'quiz' ? 'Quiz Questions' : 'Flashcards'} from ${escapeHtml(activeDoc?.name)}</h3>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn js-run-gen-again">${icon('rotate')}<span>Regenerate</span></button>
            <button type="button" class="btn btn--primary js-save-study">
              ${icon('play')}
              <span>Save &amp; Start Studying</span>
            </button>
          </div>
        </div>

        ${
          generatedResult.insufficientContent && generatedResult.reason
            ? `<div class="alert alert--warning">${icon('circle-info')}<div>${escapeHtml(generatedResult.reason)}</div></div>`
            : ''
        }

        <div class="stack-sm">
          ${items
            .map((item, idx) => {
              if (mode === 'quiz') {
                return `
                  <div class="card" style="box-shadow: var(--shadow-xs); padding: 1rem">
                    <div class="row-between">
                      <span class="badge">Q${idx + 1}</span>
                      <span class="badge badge--lavender">PDF Page ${item.sourcePage}</span>
                    </div>
                    <div style="font-weight: 700">${escapeHtml(item.question)}</div>
                    <div class="stack-sm" style="gap: 0.35rem">
                      ${item.options
                        .map(
                          (opt, oIdx) => `<div class="mono" style="font-size: 0.86rem; padding: 0.35rem 0.6rem; border-radius: 8px; border: 1.5px solid ${
                            oIdx === item.correctIndex ? 'var(--success)' : 'var(--border-subtle)'
                          }; background: ${oIdx === item.correctIndex ? 'var(--success-bg)' : '#fff'}">
                            ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(opt)} ${oIdx === item.correctIndex ? '✓' : ''}
                          </div>`
                        )
                        .join('')}
                    </div>
                    <div class="field-hint"><strong>Explanation:</strong> ${escapeHtml(item.explanation)}</div>
                    ${item.sourceExcerpt ? `<div class="field-hint mono">"${escapeHtml(item.sourceExcerpt)}"</div>` : ''}
                  </div>
                `;
              }
              return `
                <div class="card" style="box-shadow: var(--shadow-xs); padding: 1rem">
                  <div class="row-between">
                    <span class="badge">Card ${idx + 1}</span>
                    <span class="badge badge--lavender">PDF Page ${item.sourcePage}</span>
                  </div>
                  <div style="font-weight: 700">${escapeHtml(item.question)}</div>
                  <div class="muted">${escapeHtml(item.answer)}</div>
                  ${item.sourceExcerpt ? `<div class="field-hint mono">"${escapeHtml(item.sourceExcerpt)}"</div>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  function wireEvents(activeDoc) {
    container.querySelector('.js-gen-doc')?.addEventListener('change', (e) => {
      selectedDocId = e.target.value;
      startPage = 1;
      endPage = 1;
      generatedResult = null;
      generationError = '';
      render();
    });

    container.querySelector('.js-gen-preview')?.addEventListener('click', () => {
      if (selectedDocId) openPdfPreviewModal(selectedDocId);
    });

    container.querySelectorAll('.js-mode-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.val;
        generatedResult = null;
        render();
      });
    });

    container.querySelectorAll('.js-diff-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        difficulty = btn.dataset.val;
        render();
      });
    });

    container.querySelector('.js-gen-count')?.addEventListener('change', (e) => {
      count = Number(e.target.value);
    });

    container.querySelector('.js-start-page')?.addEventListener('change', (e) => {
      startPage = Math.max(1, Math.min(Number(e.target.value) || 1, activeDoc?.pageCount || 1));
    });

    container.querySelector('.js-end-page')?.addEventListener('change', (e) => {
      endPage = Math.max(startPage, Math.min(Number(e.target.value) || 1, activeDoc?.pageCount || 1));
    });

    container.querySelector('.js-gen-topic')?.addEventListener('input', (e) => {
      topic = e.target.value;
    });

    container.querySelectorAll('.js-sec-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        topic = btn.dataset.title;
        if (btn.dataset.page) {
          startPage = Number(btn.dataset.page);
          endPage = activeDoc?.pageCount || startPage;
        }
        render();
      });
    });

    const runGeneration = async () => {
      if (!activeDoc) return;
      isGenerating = true;
      generationError = '';
      abortController = new AbortController();
      await render();

      try {
        const res = await generateFromPdf(
          {
            documentName: activeDoc.name,
            pages: activeDoc.pages,
            mode,
            difficulty,
            count,
            topic,
            startPage,
            endPage
          },
          { signal: abortController.signal }
        );
        generatedResult = res;
        if (res.items.length > 0) {
          showToast(`Generated ${res.items.length} grounded ${mode === 'quiz' ? 'questions' : 'flashcards'}!`, 'success');
        }
      } catch (err) {
        if (err.code !== 'CANCELLED') {
          generationError = err.message;
        }
      } finally {
        isGenerating = false;
        abortController = null;
        await render();
      }
    };

    container.querySelector('.js-run-gen')?.addEventListener('click', runGeneration);
    container.querySelector('.js-run-gen-again')?.addEventListener('click', runGeneration);
    container.querySelector('.js-cancel-gen')?.addEventListener('click', () => {
      abortController?.abort();
    });

    container.querySelector('.js-save-study')?.addEventListener('click', () => {
      if (!activeDoc || !generatedResult?.items?.length) return;
      const baseTitle = activeDoc.name.replace(/\.pdf$/i, '');
      const deckTitle = topic ? `${baseTitle} — ${topic}` : `${baseTitle} (${difficulty})`;

      const deck = saveDeck({
        id: createId('deck'),
        title: deckTitle,
        description: `Generated from ${activeDoc.name} (pp. ${startPage}–${endPage})`,
        mode,
        difficulty,
        sourceType: 'ai-pdf',
        sourceDocId: activeDoc.id,
        sourceDocName: activeDoc.name,
        createdAt: new Date().toISOString(),
        cards:
          mode === 'flashcards'
            ? generatedResult.items.map((item) => ({ ...item, id: createId('card') }))
            : [],
        questions:
          mode === 'quiz'
            ? generatedResult.items.map((item) => ({ ...item, id: createId('q') }))
            : []
      });

      updatePrefs({ lastDeckId: deck.id, lastDocId: activeDoc.id });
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
    setDoc(docId) {
      selectedDocId = docId;
      generatedResult = null;
      generationError = '';
      listDocuments().then((latest) => {
        docs.splice(0, docs.length, ...latest);
        render();
      });
    }
  };
}
