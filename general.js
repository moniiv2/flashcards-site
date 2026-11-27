export function getCourses() {
  try {
    const raw = JSON.parse(localStorage.getItem('flash-courses'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCourses(courses) {
  localStorage.setItem('flash-courses', JSON.stringify(courses));
}

export function getCourse(courseIndex) {
  const courses = getCourses();
  const idx = Number(courseIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= courses.length) {
    return undefined;
  }
  return courses[idx];
}

export function scrollToSection(section) {
  const displaySection = document.querySelector(section);
  if (displaySection) {
    displaySection.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });
  }
}

export function nextPage(section, ref) {
  const el = document.querySelector(section);
  if (!el) return;
  el.addEventListener('click', () => {
    window.location.href = ref;
  });
}

export function nextInput() {
  const inputs = document.querySelectorAll('input');
  inputs.forEach((input, index) => {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const nextEl = inputs[index + 1];
        if (nextEl) {
          nextEl.focus();
        }
      }
    });
  });
}

export function del(delIndex, soq) {
  const idx = Number(delIndex);
  return soq.toSpliced(idx, 1);
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer;
export function showToast(message, variant = 'default') {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }

  toast.className = `toast${variant !== 'default' ? ` toast--${variant}` : ''}`;
  toast.textContent = message;

  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2400);
}
