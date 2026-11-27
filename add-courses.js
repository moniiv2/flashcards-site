import { getCourses, saveCourses, nextPage, showToast } from './general.js';
import { hydrateIcons } from './icons.js';

hydrateIcons();

const nameInput = document.querySelector('#course-name');
const infoInput = document.querySelector('#course-info');
const countBadge = document.querySelector('.js-course-count');
const dupPrompt = document.querySelector('.js-dup-prompt');
const dupText = document.querySelector('.js-dup-text');

let pendingCourse = null;

function updateCountBadge() {
  const count = getCourses().length;
  countBadge.textContent = `${count} ${count === 1 ? 'course' : 'courses'} saved`;
}

function commitCourse(courseObj) {
  const courses = getCourses();
  courses.push(courseObj);
  saveCourses(courses);

  nameInput.value = '';
  infoInput.value = '';
  pendingCourse = null;
  dupPrompt.classList.remove('is-open');
  updateCountBadge();
  showToast(`Added "${courseObj.courseName}"!`, 'success');
  nameInput.focus();
}

function handleAddAttempt() {
  const courseName = nameInput.value.trim();
  const note = infoInput.value.trim();

  if (!courseName) {
    showToast('Please enter a course name first.', 'warn');
    nameInput.focus();
    return;
  }

  const courses = getCourses();
  const duplicate = courses.some(
    (c) => (c.courseName || '').trim().toLowerCase() === courseName.toLowerCase()
  );

  if (duplicate) {
    pendingCourse = { courseName, note, questions: [] };
    dupText.textContent = `"${courseName}" is already in your courses. Add another copy?`;
    dupPrompt.classList.add('is-open');
    return;
  }

  commitCourse({ courseName, note, questions: [] });
}

document.querySelector('.js-add1').addEventListener('click', handleAddAttempt);

document.querySelector('.js-dup-confirm').addEventListener('click', () => {
  if (pendingCourse) {
    commitCourse(pendingCourse);
  }
});

document.querySelector('.js-dup-cancel').addEventListener('click', () => {
  pendingCourse = null;
  dupPrompt.classList.remove('is-open');
  nameInput.focus();
});

nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    infoInput.focus();
  }
});

infoInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    handleAddAttempt();
  }
});

nextPage('.js-done', 'home02.html');
updateCountBadge();
nameInput.focus();
