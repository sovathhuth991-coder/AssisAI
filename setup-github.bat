@echo off
setlocal
cd /d "%~dp0"

echo ============================================================
echo   AssisAI - GitHub Setup
echo ============================================================
echo.

echo Checking for git...
where git >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Git is not installed. Download from https://git-scm.com
    pause
    exit /b 1
)

echo Initializing git repository...
git init
git add .
echo.
echo Committing all files...
git commit -m "AssisAI initial commit - AI Business Document Assistant" || echo "Nothing new to commit"
echo.
echo Adding remote origin...
git remote remove origin 2>nul
git remote add origin https://github.com/sovathhuth991-coder/AssisAI.git
echo.
echo Pushing to GitHub...
git branch -M main
git push -u origin main
echo.
echo Done! Your code is now on GitHub at:
echo   https://github.com/sovathhuth991-coder/AssisAI
echo.
echo Next: Go to Render.com, connect this repo, and add env vars:
echo   CLOUD=true
echo   FIRESTORE_PROJECT=assisai-86a23
echo   GCS_BUCKET=assisai-86a23.appspot.com
echo   FIREBASE_SERVICE_ACCOUNT=<your service account JSON>
echo.
pause
