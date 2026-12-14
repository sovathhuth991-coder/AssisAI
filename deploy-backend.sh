services:
  - type: web
    name: assisai-backend
    env: node
    buildCommand: npm install
    startCommand: node backend/server.js
    autoDeploy: true
    plan: free
    envVars:
      - key: CLOUD
        value: "true"
      - key: FIRESTORE_PROJECT
        value: assisai-86a23
      - key: GCS_BUCKET
        value: "your-gcs-bucket-name"
      - key: PORT
        value: "8080"