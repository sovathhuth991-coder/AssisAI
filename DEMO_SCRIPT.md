# AssisAI — Live Demonstration Script

Use this as your presenter's guide on demo day. Total time: ~12–15 minutes.
Everything below was verified working on the live system as of 15 Dec 2026.

**Before you start:**
- Backend healthy: open `https://assisai.onrender.com/api/health` — expect `{"ok":true,"cloud":true,...}` with `documents: 4`.
- Logged out of the app (or use a clean browser profile) so you can show the login step.
- Have one sample document open in a new tab for Scenario 3 (e.g. `Reimbursement Policy.txt`) — you'll need it for the human-verification step.

---

## The 10-step walkthrough

### 1. The business problem (30 sec)
> "Employees spend too much time digging through company documents — policies, handbooks, procedures — to answer everyday questions like leave rules and expense claims. We built an AI assistant that answers from the company's own documents and always cites where the answer came from."

### 2. What the AI can search (30 sec)
Show the **Documents** page. Point out the knowledge base: 4 live documents (Employee Handbook, Leave Policy, Reimbursement Policy, Work Procedures & Safety Guidelines), each with its section count and `ready` status, all stored in Firestore on Firebase.

> "These are the only sources the AI may use. It cannot answer from general knowledge."

### 3. Document upload pipeline (45 sec)
> "When an admin uploads a document, the system extracts the text, splits it into sections, and stores it as searchable chunks with source metadata — document name and section — so every answer can be traced back."

Optionally show a re-upload creating version 2 while v1 is marked inactive (document versioning).

### 4. The assistant interface (20 sec)
Navigate to **Ask a question** (chat). Note: chat box, answer area, source citations, and the Correct / Incorrect / Info-missing feedback buttons.

### 5. Scenario 1 — Successful search
Type:
> **"How do I claim expenses for meals while traveling?"**

Expected: the assistant returns sentences from the Reimbursement Policy (purpose, claim limits, rejection rules) with `Source: Reimbursement Policy.txt – PURPOSE` and `– Rejection` citations.

> "The system found the right document, found the right sections, and told us exactly where each sentence came from."

Note the yellow banner: it's transparent that this run used keyword extraction (no LLM key configured). If you add a free Groq key, the same question produces flowing prose with the same citations.

### 6. The generated answer (30 sec)
Point at the answer structure: short extracted facts, each anchored to a named document + section. Emphasize: the AI never invents numbers — if it's not in the documents, it doesn't say it.

### 7. Source reference (20 sec)
Click/point at the source lines (`§Reimbursement Policy.txt · PURPOSE`).

> "Every claim links back to a real section of a real company document."

### 8. Scenario 3 — Human verification
Open the pre-opened tab with `Reimbursement Policy.txt`, scroll to the **PURPOSE** and **Rejection** sections, and show the cited text matches the source document word for word.

> "The employee's final check is one click: open the cited section, confirm it matches. Important decisions stay with people, not the AI."

Then click **Correct** on the answer in the app.

### 9. Scenario 2 — Missing information
Type:
> **"What is the company's remote work policy?"**

Expected (verbatim):
> "I could not find this information in the available company documents. Please contact the appropriate department for confirmation."

> "This is the safety feature: the assistant refuses to invent company policy. It flags the gap so the employee knows to go to the responsible department, and admins can use the 'Info missing' feedback to upload the document that's lacking."

Click **Info missing** on that answer.

### 10. Results (60 sec)
Show the Phase L measurement sheet (next file): two timed questions answered the traditional way vs. through the assistant.

> "On the same questions, the traditional process took X minutes; the assistant took Y seconds — roughly Z% faster, with every answer traceable to a source. And because documents stay versioned and searchable, when a policy changes the admin re-uploads and the old version is automatically retired."

End.

---

## Backup Q&A (in case you get asked)

- **Where does the data live?** Firebase Cloud Firestore (project assisai-86a23). Document bytes in an `object_store` collection; chunks with section metadata in `document_chunks`.
- **Where does the app run?** Frontend on Firebase Hosting; API backend on Render (`assisai.onrender.com`); code on GitHub.
- **What happens when a policy changes?** Admin re-uploads → old version marked inactive → new version processed → search uses only the active version.
- **Can employees change policy through feedback?** No. Feedback (Correct / Incorrect / Info missing) is recorded for admins to review; it never auto-modifies documents.
- **What if the AI is wrong?** The employee clicks **Incorrect**, the issue is recorded in the feedback collection, and the admin reviews it. The human always makes the final decision.
