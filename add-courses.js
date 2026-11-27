import { getCourses, saveCourses, showToast } from './general.js';
import { hydrateIcons } from './icons.js';

hydrateIcons();

const nameInput = document.querySelector('#course-name');
const infoInput = document.querySelector('#course-info');
const countBadge = document.querySelector('.js-course-count');
const dupPrompt = document.querySelector('.js-dup-prompt');
const dupText = document.querySelector('.js-dup-text');

let pendingCourse = null;
let redirectAfterDup = false;

function updateCountBadge() {
  const count = getCourses().length;
  countBadge.textContent = `${count} ${count === 1 ? 'course' : 'courses'} saved`;
}

function commitCourse(courseObj, redirectAfter = false) {
  const courses = getCourses();
  courses.push(courseObj);
  saveCourses(courses);

  nameInput.value = '';
  infoInput.value = '';
  pendingCourse = null;
  redirectAfterDup = false;
  dupPrompt.classList.remove('is-open');
  updateCountBadge();

  if (redirectAfter) {
    window.location.href = 'home02.html';
    return;
  }

  showToast(`Added "${courseObj.courseName}"!`, 'success');
  nameInput.focus();
}

function handleAddAttempt(redirectAfter = false) {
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
    redirectAfterDup = redirectAfter;
    dupText.textContent = `"${courseName}" is already in your courses. Add another copy?`;
    dupPrompt.classList.add('is-open');
    return;
  }

  commitCourse({ courseName, note, questions: [] }, redirectAfter);
}

document.querySelector('.js-add1').addEventListener('click', () => handleAddAttempt(false));

document.querySelector('.js-dup-confirm').addEventListener('click', () => {
  if (pendingCourse) {
    commitCourse(pendingCourse, redirectAfterDup);
  }
});

document.querySelector('.js-dup-cancel').addEventListener('click', () => {
  pendingCourse = null;
  redirectAfterDup = false;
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
    handleAddAttempt(false);
  }
});

document.querySelector('.js-done').addEventListener('click', () => {
  const courseName = nameInput.value.trim();
  const note = infoInput.value.trim();

  if (!courseName && !note) {
    window.location.href = 'home02.html';
    return;
  }

  handleAddAttempt(true);
});

updateCountBadge();
nameInput.focus();
