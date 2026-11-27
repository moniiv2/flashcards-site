import {
  scrollToSection,
  getCourses,
  saveCourses,
  getCourse,
  nextPage,
  del,
  escapeHtml,
  showToast
} from './general.js';
import { icon, hydrateIcons } from './icons.js';

hydrateIcons();

const url = new URL(window.location.href);
const rawIndex = url.searchParams.get('courseIndex');
const courseIndex = rawIndex !== null && rawIndex !== '' ? Number(rawIndex) : -1;

const headerEl = document.querySelector('.js-header');
const bodyEl = document.querySelector('.js-course-body');
const countBadge = document.querySelector('.js-q-count');

nextPage('.js-out', 'home02.html');

const initialCourse = getCourse(courseIndex);

if (!initialCourse) {
  headerEl.innerHTML = '<h2>Course not found</h2>';
  countBadge.style.display = 'none';
  bodyEl.innerHTML = `
    <div class="empty-state">
      ${icon('face-frown')}
      <h3>We couldn't find that course</h3>
      <p>It may have been deleted or the link is missing a course.</p>
      <a href="home02.html" class="btn" style="margin-top: 0.5rem">
        ${icon('arrow-left')}
        <span>Go to My Courses</span>
      </a>
    </div>
  `;
} else {
  const noteTrimmed = (initialCourse.note || '').trim();
  headerEl.innerHTML = `
    <h2>${escapeHtml(initialCourse.courseName)}</h2>
    ${noteTrimmed ? `<p class="course-subtitle">${escapeHtml(noteTrimmed)}</p>` : ''}
  `;

  const questionsEl = document.querySelector('.js-questions');
  const questionInput = document.querySelector('.js-question');
  const answerInput = document.querySelector('.js-answer');

  function renderQuestions() {
    const course = getCourse(courseIndex);
    const courseQuestions = Array.isArray(course?.questions) ? course.questions : [];

    countBadge.textContent = `${courseQuestions.length} ${
      courseQuestions.length === 1 ? 'question' : 'questions'
    }`;

    if (courseQuestions.length === 0) {
      questionsEl.innerHTML = `
        <div class="empty-state">
          ${icon('face-frown')}
          <h3>You have no questions for this course yet</h3>
          <p>Use the form below to add your first question and answer.</p>
        </div>
      `;
      return;
    }

    questionsEl.innerHTML = courseQuestions
      .map(
        (q, index) => `
          <div class="question-container">
            <a
              class="question-link"
              href="flash!.html?question-index=${index}&courseIndex=${courseIndex}"
              title="Preview card"
            >
              <span class="question-num">Q${index + 1}</span>
              <span class="question-text">${escapeHtml(q.question)}</span>
            </a>
            <button
              type="button"
              class="js-del2"
              data-index="${index}"
              aria-label="Delete question ${index + 1}"
              title="Delete question"
            >
              ${icon('trash')}
            </button>
          </div>
        `
      )
      .join('');

    document.querySelectorAll('.js-del2').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ind = Number(btn.dataset.index);
        const courses = getCourses();
        courses[courseIndex].questions = del(ind, courses[courseIndex].questions);
        saveCourses(courses);
        renderQuestions();
        showToast('Question removed');
      });
    });
  }

  function addQuestion() {
    const question = questionInput.value.trim();
    const answer = answerInput.value.trim();

    if (!question || !answer) {
      showToast('Please add both a question and an answer.', 'warn');
      if (!question) {
        questionInput.focus();
      } else {
        answerInput.focus();
      }
      return;
    }

    const courses = getCourses();
    courses[courseIndex].questions.push({ question, answer });
    saveCourses(courses);

    questionInput.value = '';
    answerInput.value = '';
    renderQuestions();
    showToast('Flashcard added!', 'success');
    questionInput.focus();
  }

  document.querySelector('.js-addq').addEventListener('click', addQuestion);

  questionInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      answerInput.focus();
    }
  });

  answerInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      addQuestion();
    }
  });

  document.querySelector('.js-add-q').addEventListener('click', () => {
    scrollToSection('.js-add-questions');
    setTimeout(() => questionInput.focus(), 350);
  });

  document.querySelector('.js-practice').addEventListener('click', () => {
    const latest = getCourse(courseIndex);
    if (!latest || !latest.questions || latest.questions.length === 0) {
      showToast('Add at least one question first!', 'warn');
      scrollToSection('.js-add-questions');
      setTimeout(() => questionInput.focus(), 350);
      return;
    }
    window.location.href = `flash!.html?courseIndex=${courseIndex}`;
  });

  renderQuestions();
}
