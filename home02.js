import { getCourses, saveCourses, nextPage, del, escapeHtml, showToast } from './general.js';
import { icon, hydrateIcons } from './icons.js';

hydrateIcons();

const allCoursesContainer = document.querySelector('.js-all-courses');
const totalBadge = document.querySelector('.js-total-courses');

function renderCoursesSummary() {
  const courses = getCourses();
  totalBadge.textContent = `${courses.length} ${courses.length === 1 ? 'course' : 'courses'}`;

  if (courses.length === 0) {
    allCoursesContainer.innerHTML = `
      <div class="empty-state">
        ${icon('face-frown')}
        <h3>You have no courses yet</h3>
        <p>Click "Add more courses" below to create your first flashcard deck.</p>
      </div>
    `;
    return;
  }

  allCoursesContainer.innerHTML = `
    <h3 class="section-heading">Here are all your courses!</h3>
    <div class="courses-list js-courselist"></div>
  `;

  const listEl = document.querySelector('.js-courselist');
  let coursesSummary = '';

  courses.forEach((course, index) => {
    const noteText = (course.note || '').trim() || 'Basically a course I should study';
    const qCount = Array.isArray(course.questions) ? course.questions.length : 0;

    coursesSummary += `
      <div class="course-00">
        <a class="course-link" href="learn-courses.html?courseIndex=${index}">
          <h3>${escapeHtml(course.courseName)}</h3>
          <p class="notes">note: ${escapeHtml(noteText)}</p>
          <span class="course-meta">
            ${icon('layer-group')}
            <span>${qCount} ${qCount === 1 ? 'card' : 'cards'}</span>
          </span>
        </a>
        <button
          type="button"
          class="del-butt"
          data-index="${index}"
          aria-label="Delete ${escapeHtml(course.courseName)}"
          title="Delete course"
        >
          ${icon('trash')}
        </button>
      </div>
    `;
  });

  listEl.innerHTML = coursesSummary;

  document.querySelectorAll('.del-butt').forEach((button) => {
    button.addEventListener('click', () => {
      const ind = Number(button.dataset.index);
      const currentCourses = getCourses();
      const removed = currentCourses[ind];
      const updated = del(ind, currentCourses);
      saveCourses(updated);
      renderCoursesSummary();
      if (removed) {
        showToast(`Deleted "${removed.courseName}"`);
      }
    });
  });
}

renderCoursesSummary();
nextPage('.js-add', 'add-courses.html');
