# AssisAI

A complete, self-contained web app that lets employees ask natural-language
questions about company documents, run structured research briefings, and
receive grounded answers with source citations — while administrators manage
the knowledge base.

Built to demonstrate the workflow in the A-to-Z guide: upload documents,
search, answer, cite sources, verify, collect feedback, and improve.

## What it does

- **Admin upload** — upload PDF / DOCX / TXT / MD documents; the app extracts
  the text, splits it into section-aware chunks, and indexes it for search.
  Re-uploading the same filename creates a new version and retires the old one.
- **Ask questions** — employees type a question; the app retrieves the most
  relevant document sections and generates an answer, citing exactly which
  document and section each claim comes from.
- **Research briefings** — run a structured research on any topic across the
  knowledge base (optionally scoped to one document). The result is a report
  with Summary, Key findings, Details by section, and Gaps — every finding
  carries its source citation.
- **Grounded, no-invented-answers** — if the information is not in the
  documents, the assistant says so instead of making it up.
- **Feedback loop** — employees mark answers correct/incorrect; admins review
  reports and refresh the knowledge base.
- **Works offline or with an LLM** — without an API key it uses keyword
  extraction to find the relevant sentences. With a key it generates full
  natural-language answers from the same retrieved context.

## Quick start (Windows, double-click)

1. Double-click **`start-app.bat`**.
2. On first run it installs dependencies, creates `.env`, and opens
   `http://localhost:3000` in your browser.

Log in with either demo account:

| Role | Username | Password |
|---|---|---|
| Administrator | `admin` | `admin123` |
| Employee | `employee` | `employee123` |

Then:

- **Admin** → *Documents* → upload the sample files in
  `uploads/sample-documents/` (or your own PDFs/DOCXs).
- **Employee** → *Ask a question* → try:
  - "How many days of paid sick leave do I get?"
  - "What is the procedure for a business expense claim?"
  - "What are the working hours and break policy?"
  - "What is the overtime pay rate?"
- **Employee** → *Research* → try a topic like
  "How employees take and request leave of every type", optionally
  focused on a single document.

## Manual start (from a terminal)

```bash
npm install
copy .env.example .env      # Windows (or cp .env.example .env on Mac/Linux)
npm start                   # opens at http://localhost:3000
```

## Connecting your free LLM API key

The AI layer is **OpenAI-compatible**, so it works with any provider that
offers a chat endpoint — including free API keys.

1. Open `.env` in a text editor.
2. Set:

```env
LLM_API_KEY=paste-your-key
LLM_BASE_URL=https://your-provider/v1   # e.g. https://openrouter.ai/api/v1
LLM_MODEL=your-model-name
```

3. Restart the app. The dashboard status line should read "AI model
   connected". Until you do this, answers use keyword extraction (clearly
   labeled in the chat) — the rest of the workflow still works.

> The server keeps the API key on the backend only; the frontend never sees
> it. That matches the architecture requirement in the guide.

## Sample documents

Four sample company documents are included in `uploads/sample-documents/`
so the demo runs out of the box:

- `Employee Handbook.txt` — working hours, overtime, benefits
- `Leave Policy.txt` — annual / sick / maternity / paternity leave
- `Reimbursement Policy.txt` — expense claims and limits
- `Work Procedures & Safety Guidelines.txt` — shift procedure, safety rules

Copy any of them into `uploads/company-documents/` **or** upload them through
the admin *Documents* page (recommended, so they get processed).

## Project structure

```
AI-Business-Document-Assistant/
├── start-app.bat                ← double-click to run on Windows
├── .env.example                 ← copy to .env, add your API key
├── package.json
├── backend/
│   ├── server.js                ← Express server, static hosting, routing
│   ├── config.js                ← reads .env, all tunable settings
│   ├── database.js              ← JSON-file data store
│   ├── middleware/authentication.js
│   ├── routes/                  ← auth / documents / chat / research / feedback
│   └── services/
│       ├── textExtractor.js     ← PDF/DOCX/TXT → clean text
│       ├── chunker.js           ← section-aware chunking
│       ├── searchService.js     ← TF-IDF search (+ optional embeddings)
│       ├── documentProcessor.js ← orchestrates the pipeline
│       └── aiService.js         ← LLM call or keyword fallback
├── frontend/
│   ├── login.html  dashboard.html  chat.html  documents.html  research.html  feedback.html
│   ├── css/style.css
│   └── js/ (api, auth, dashboard, chat, documents, research, feedback)
├── database/                    ← auto-created JSON data files
└── uploads/
    ├── sample-documents/        ← ready-to-use sample policies
    └── company-documents/       ← where uploads are stored
```

## How the AI works (RAG)

```
question → retrieve top-K chunks (TF-IDF) → build context → LLM → answer + citations
```

The AI is instructed to answer **only** from the retrieved excerpts and to cite
sources, and to say "not found" when the context doesn't contain the answer.
Retrieval scores and the chosen excerpt per source are saved with every
conversation for auditability.

## Testing checklist (from the guide)

- [ ] Successful search — question with a known answer returns the right section
- [ ] Rephrased question — different wording still retrieves the same answer
- [ ] Missing information — question not in documents returns the "not found" message
- [ ] Source reference — each answer cites the correct document + section
- [ ] Research briefing — a research topic returns a structured report with citations and a Gaps section
- [ ] Research scoped to one document — focusing a research on a single document uses only that document
- [ ] Updated document — re-upload replaces the old version
- [ ] Permissions — employees cannot upload/delete; only admins can
- [ ] Feedback — employee reports show up in the admin feedback list

## Live demonstration order (Phase M)

The demo follows this sequence, matching the A-to-Z guide:

1. State the business problem — employees waste time hunting through documents.
2. Show the knowledge base — the uploaded company documents.
3. Ask a question — employee asks "How many days of paid sick leave do I get?"
4. Show the AI answer — grounded in the leave policy, with § source citations.
5. Verify — open the original document and confirm the answer matches.
6. Ask something the documents don't cover — the assistant says "not found"
   instead of inventing an answer (Scenario 2).
7. Run a **research** — e.g. "How employees take and request leave of every
   type", optionally focused on a single document. Show the structured
   briefing (Summary → Key findings → Details by section → Gaps) and note
   that every finding carries a citation and that gaps are listed instead of
   filled with invented policy.
8. Report feedback — mark an answer "Useful"/"Not accurate"; as admin,
   review the report on the Feedback page.
9. Show the results — time saved versus manual searching, accuracy, and that
   human verification remains in the loop.

## Security notes (demo-grade)

This is built as a demonstration. Passwords are salted SHA-256 and sessions
are opaque tokens, but for production you would use a real database,
HTTPS, proper password hashing (bcrypt/argon2), and per-document ACLs.
