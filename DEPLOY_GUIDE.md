# AssisAI Deployment Guide (No Credit Card Required)

## Overview

| Part | Hosting | Cost |
|------|---------|------|
| Frontend | Firebase Hosting | Free ✅ |
| Backend | Render.com | Free tier (no card needed) |
| Database | Firestore (GCP) | Free tier |
| Storage | Cloud Storage (GCP) | Free tier |

---

## Step 1: Push Code to GitHub

From your project folder:

```bash
git init
git add .
git commit -m "AssisAI initial commit"
git remote add origin https://github.com/sovathhuth991-coder/AssisAI.git
git branch -M main
git push -u origin main
```

---

## Step 2: Create a Firebase Service Account

Your backend needs credentials to talk to Firestore and Cloud Storage.

1. Go to [Firebase Console](https://console.firebase.google.com)
2. Select project **assisai-86a23**
3. Go to **Project Settings** (gear icon) → **Service accounts**
4. Click **Generate new private key** → Download the JSON file

Keep this file safe — it contains your project credentials.

---

## Step 3: Enable Firestore & Cloud Storage

1. In Firebase Console → **Build → Firestore Database** → Create database → Start in test mode → Choose a location near you
2. In Firebase Console → **Build → Storage** → Get Started → Continue → Choose a location

Note your GCS bucket name: `assisai-86a23.appspot.com`

---

## Step 4: Deploy to Render.com

1. Go to [Render.com](https://render.com) and sign up (no credit card needed)
2. Click **New → Web Service**
3. Connect your GitHub account and select **AssisAI** repo
4. Render will auto-detect `render.yaml` — click **Advanced** and add these environment variables:

| Key | Value |
|-----|-------|
| `CLOUD` | `true` |
| `FIRESTORE_PROJECT` | `assisai-86a23` |
| `GCS_BUCKET` | `assisai-86a23.appspot.com` |
| `FIREBASE_SERVICE_ACCOUNT` | Paste the **entire contents** of your downloaded service account JSON (one line, no newlines) |

5. Click **Create Web Service**

Render will build and deploy. You'll get a URL like `https://assisai-backend.onrender.com`.

---

## Step 5: Link Firebase Frontend to Render Backend

Open `frontend/js/api.js` and update the API base URL:

```javascript
const API_BASE_URL = 'https://assisai-backend.onrender.com'; // ← your Render URL
```

Then update `fetch()` calls in `api.js` to use `API_BASE_URL`:

```javascript
const res = await fetch(`${API_BASE_URL}/api/chat`, { ... });
```

Or simply redeploy Firebase hosting after updating.

---

## Step 6: Redeploy Firebase Hosting

```bash
cd frontend
npx firebase-tools deploy --only hosting
```

---

## Step 7: Test Your Live App

1. Open your Firebase Hosting URL
2. Login with `admin` / `admin123` or `employee` / `employee123`
3. Upload documents and test the AI assistant

---

## Troubleshooting

- **CORS errors**: Make sure Render backend has CORS enabled (already configured in `backend/server.js`)
- **Firestore permission denied**: Make sure Firestore is in test mode or add proper rules
- **Render build fails**: Check Render logs → Make sure `npm install` completes successfully
