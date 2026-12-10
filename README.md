# FlashLearn AI

A Bento-Brutalist, desktop-first AI learning platform built around **strictly PDF-grounded** flashcards and multiple-choice quizzes powered by the Gemini API.

## Key Features

- **Dedicated Pages & Responsive Shell**: Landing/Onboarding (`index.html`), Google Authentication (`auth.html`), Bento Analytics Dashboard (`dashboard.html`), Document & Deck Library (`library.html`), PDF Upload & Processing (`upload.html`), Flashcard Studio (`flashcards.html`), Quiz Assessment (`quiz.html`), Quiz Results & Review (`results.html`), and Profile & Settings (`settings.html`).
- **Google OAuth 2.0 Authentication**: Uses Google Identity Services (`authService.js`) paired with server-side ID token verification (`api/auth/google.js`, `lib/auth.js`) and signed `HttpOnly` session cookies. No passwords or email/password forms are used.
- **Real Client-Side PDF Processing**: Uses self-hosted `pdfjs-dist` (`vendor/pdfjs/`) to validate PDFs, extract text page-by-page, detect outline sections, and render page previews inside the browser.
- **Strictly PDF-Grounded Gemini AI Proxy**: Requests run through `/api/generate` (`lib/gemini.js`) using `GEMINI_API_KEY` from server environment variables (never exposed to the client). Every generated flashcard and quiz question includes a `sourcePage` and verbatim `sourceExcerpt`.
- **Interactive Learning Modes**:
  - **Flashcards**: 3D card flip, Previous/Next, Shuffle, Difficult Card Queue & Revisit mode, manual card editor, and keyboard shortcuts (`Space`, `←`, `→`, `D`).
  - **Quizzes**: 4-option multiple choice, Immediate Feedback or End-of-Quiz Exam mode, question navigator, scoring, explanations, PDF citations, and Retry Incorrect Questions.
- **Legacy Compatibility**: Existing courses stored under `localStorage['flash-courses']` are automatically preserved and synchronized.
- **PWA Support**: Includes `manifest.webmanifest`, PNG app icons (`pwa-icons/`), `sw.js`, and `offline.html`. Cached UI pages and browser-stored decks work offline; Gemini AI generation and Google OAuth require an internet connection.

## Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```env
PORT=3000
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
GOOGLE_CLIENT_ID=your_google_oauth_web_client_id.apps.googleusercontent.com
SESSION_SECRET=a_long_random_hex_secret
```

### Setting Up Google OAuth

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Application type: **Web application**).
3. Add your authorized JavaScript origins (e.g. `http://localhost:3000` for local development, plus your production domain).
4. Copy the Client ID into `GOOGLE_CLIENT_ID` in `.env`.

### Getting a Gemini API Key

1. Create an API key in [Google AI Studio](https://aistudio.google.com/).
2. Set `GEMINI_API_KEY` in `.env` (or in your hosting platform's secret environment variables).

## Running Locally

```bash
npm install
npm start
```

Open `http://localhost:3000`.

To run the automated test suite:

```bash
npm test
```

## Architecture & Storage Notes

- **Browser Storage Boundary**: Uploaded PDFs (including binary buffers for preview) are stored in IndexedDB (`flashlearn_db`), while decks, quiz attempts, and session history are stored in `localStorage`. Because there is no remote database attached yet, browser storage is local to the device/browser and does not provide cross-device cloud sync.
- **Serverless Readiness**: Endpoints under `api/` share core modules in `lib/`, allowing deployment to Node serverless platforms (e.g. Vercel) as well as running directly via `server.js`.
