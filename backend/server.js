const path = require('path');
const fs = require('fs');
const express = require('express');
const dataStore = require('./dataStore');
const { testConnection, resolveLlmConfig } = require('./services/aiService');
const { requireAuth } = require('./middleware/authentication');

const authRoutes = require('./routes/authRoutes');
const documentRoutes = require('./routes/documentRoutes');
const chatRoutes = require('./routes/chatRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const researchRoutes = require('./routes/researchRoutes');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(require('cors')({
  origin: ['https://*.firebaseapp.com', 'https://*.firebase.com', 'http://localhost:3000'],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true