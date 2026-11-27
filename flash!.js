import { getCourse, escapeHtml } from './general.js';
import { icon, hydrateIcons } from './icons.js';

hydrateIcons();

const params = new URL(window.location.href).searchParams;
const rawCourseIndex = params.get('courseIndex');
const courseIndex = rawCourseIndex !== null && rawCourseIndex !== '' ? Number(rawCourseIndex) : -1;

const rawQuestionIndex = params.get('question-index');
const hasSingleQuestion =
  rawQuestionIndex !== null &&
  rawQuestionIndex !== '' &&
  rawQuestionIndex !== 'NaN' &&
  !Number.isNaN(Number(rawQuestionIndex));
const singleQuestionIndex = hasSingleQuestion ? Number(rawQuestionIndex) : -1;

const backBtn = document.querySelector('.js-back');
const progressEl = document.querySelector('.js-progress');
const courseTitleEl = document.querySelector('.js-course-title');
const sceneEl = document.querySelector('.js-scene');
const flashcardEl = document.querySelector('.js-flashcard');
const frontEl = document.querySelector('.js-front');
const backFaceEl = document.querySelector('.js-back-face');

const currentCourse = getCourse(courseIndex);
const backHref =
  Number.isInteger(courseIndex) && courseIndex >= 0
    ? `learn-courses.html?courseIndex=${courseIndex}`
    : 'home02.html';

backBtn.addEventListener('click', () => {
  window.location.href = backHref;
});

function showErrorState(title, message, href = backHref, label = 'Go Back') {
  progressEl.textContent = 'Oops';
  sceneEl.innerHTML = `
    <div class="done-card">
      ${icon('face-frown')}
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(message)}</p>
      <a href="${href}" class="btn">
        ${icon('arrow-left')}
        <span>${escapeHtml(label)}</span>
      </a>
    </div>
  `;
}

if (!currentCourse) {
  showErrorState(
    'Course not found',
    'We could not find that course in your saved decks.',
    'home02.html',
    'Back to Courses'
  );
} else if (!Array.isArray(currentCourse.questions) || currentCourse.questions.length === 0) {
  courseTitleEl.textContent = currentCourse.courseName;
  showErrorState(
    'No flashcards yet',
    'Add at least one question to start practicing this course.',
    backHref,
    'Add Questions'
  );
} else {
  courseTitleEl.textContent = currentCourse.courseName;
  const allQuestions = currentCourse.questions;

  if (hasSingleQuestion) {
    const picked = allQuestions[singleQuestionIndex];
    if (!picked) {
      showErrorState('Card not found', 'That question no longer exists in this course.');
    } else {
      renderSinglePreview(picked);
    }
  } else {
    startPracticeSession(allQuestions);
  }
}

function setFlipped(flipped) {
  flashcardEl.classList.toggle('is-flipped', flipped);
}

function renderSinglePreview(card) {
  progressEl.textContent = `Card ${singleQuestionIndex + 1} of ${currentCourse.questions.length}`;

  frontEl.innerHTML = `
    <div class="card-face-head">
      <span class="side-badge">Question</span>
      <span class="flip-hint">Tap card or press Space to flip</span>
    </div>
    <div class="card-content js-flip-area">
      <h1 class="flash-q">${escapeHtml(card.question)}</h1>
    </div>
    <div class="card-actions card-actions--split">
      <button type="button" class="btn btn-secondary js-done-preview">
        ${icon('circle-check')}
        <span>Done</span>
      </button>
      <button type="button" class="btn js-show-answer">
        ${icon('eye')}
        <span>Show Answer</span>
      </button>
    </div>
  `;

  backFaceEl.innerHTML = `
    <div class="card-face-head">
      <span class="side-badge">Answer</span>
      <span class="flip-hint">Tap card or press Space to flip</span>
    </div>
    <div class="card-content js-flip-area">
      <p class="answer">${escapeHtml(card.answer)}</p>
    </div>
    <div class="card-actions card-actions--split">
      <button type="button" class="btn btn-secondary js-flip-question">
        ${icon('rotate')}
        <span>Show Question</span>
      </button>
      <button type="button" class="btn js-done-preview">
        ${icon('circle-check')}
        <span>Done</span>
      </button>
    </div>
  `;

  frontEl.querySelector('.js-show-answer').addEventListener('click', () => setFlipped(true));
  backFaceEl.querySelector('.js-flip-question').addEventListener('click', () => setFlipped(false));
  frontEl.querySelector('.js-flip-area').addEventListener('click', () => setFlipped(true));
  backFaceEl.querySelector('.js-flip-area').addEventListener('click', () => setFlipped(false));

  document.querySelectorAll('.js-done-preview').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.location.href = backHref;
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') {
      event.preventDefault();
      setFlipped(!flashcardEl.classList.contains('is-flipped'));
    }
  });
}

function shuffleCards(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startPracticeSession(questions) {
  let deck = shuffleCards(questions);
  let position = 0;

  function renderCard() {
    if (position >= deck.length) {
      renderComplete();
      return;
    }

    const currentQ = deck[position];
    progressEl.textContent = `Card ${position + 1} of ${deck.length}`;
    setFlipped(false);

    frontEl.innerHTML = `
      <div class="card-face-head">
        <span class="side-badge">Question</span>
        <span class="flip-hint">Tap card or press Space</span>
      </div>
      <div class="card-content js-flip-area">
        <h1 class="flash-q">${escapeHtml(currentQ.question)}</h1>
      </div>
      <div class="card-actions">
        <button type="button" class="btn js-show-answer">
          ${icon('eye')}
          <span>Show Answer</span>
        </button>
      </div>
    `;

    backFaceEl.innerHTML = `
      <div class="card-face-head">
        <span class="side-badge">Answer</span>
        <span class="flip-hint">Tap card to flip back</span>
      </div>
      <div class="card-content js-flip-area">
        <p class="answer">${escapeHtml(currentQ.answer)}</p>
      </div>
      <div class="card-actions card-actions--split">
        <button type="button" class="btn btn-secondary js-retry1">
          ${icon('rotate')}
          <span>Try Again</span>
        </button>
        <button type="button" class="btn js-next1">
          <span>${position + 1 === deck.length ? 'Finish' : 'Next Card'}</span>
          ${icon('arrow-right')}
        </button>
      </div>
    `;

    frontEl.querySelector('.js-show-answer').addEventListener('click', () => setFlipped(true));
    frontEl.querySelector('.js-flip-area').addEventListener('click', () => setFlipped(true));

    backFaceEl.querySelector('.js-retry1').addEventListener('click', () => setFlipped(false));
    backFaceEl.querySelector('.js-flip-area').addEventListener('click', () => setFlipped(false));

    let advancing = false;
    backFaceEl.querySelector('.js-next1').addEventListener('click', () => {
      if (advancing) return;
      advancing = true;
      position += 1;
      if (position >= deck.length) {
        renderComplete();
      } else {
        setFlipped(false);
        setTimeout(renderCard, 260);
      }
    });
  }

  function renderComplete() {
    progressEl.textContent = `Completed ${deck.length}/${deck.length}`;
    sceneEl.innerHTML = `
      <div class="done-card">
        ${icon('face-smile')}
        <h2>You practiced all ${deck.length} ${deck.length === 1 ? 'card' : 'cards'}!</h2>
        <p>Nice work! Ready for another shuffled round or want to add more questions?</p>
        <div class="card-actions">
          <button type="button" class="btn btn-secondary js-add-more">
            ${icon('plus')}
            <span>Add More Questions</span>
          </button>
          <button type="button" class="btn js-restart">
            ${icon('rotate')}
            <span>Practice Again</span>
          </button>
        </div>
      </div>
    `;

    document.querySelector('.js-restart').addEventListener('click', () => {
      window.location.reload();
    });

    document.querySelector('.js-add-more').addEventListener('click', () => {
      window.location.href = backHref;
    });
  }

  document.addEventListener('keydown', (event) => {
    if (position >= deck.length) return;
    if (event.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') {
      event.preventDefault();
      setFlipped(!flashcardEl.classList.contains('is-flipped'));
    } else if (event.key === 'ArrowRight' && flashcardEl.classList.contains('is-flipped')) {
      event.preventDefault();
      backFaceEl.querySelector('.js-next1')?.click();
    } else if (event.key.toLowerCase() === 'r' && flashcardEl.classList.contains('is-flipped')) {
      event.preventDefault();
      setFlipped(false);
    }
  });

  renderCard();
}
