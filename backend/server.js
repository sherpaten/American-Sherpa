require('dotenv').config();

const express = require('express');
const cors = require('cors');

const {
  processReservationMessage,
} = require('./src/services/reservationAI');

const {
  connectDatabase,
  getDatabase,
} = require('./src/config/database');
const { isDatabaseReady } = require('./src/utils/healthChecks');

const memberRoutes = require('./src/routes/members');
const authRoutes = require('./src/routes/auth');
const memberPortalRoutes = require('./src/routes/memberPortal');
const { startMembershipReminderScheduler } = require('./src/services/membershipReminders');
const { startMembershipEmailRetryScheduler } = require('./src/services/membershipEmail');

const app = express();

// Render serves the API behind one trusted reverse-proxy hop. This allows
// rate-limit middleware to use the originating client IP from that proxy.
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;

// ========================================
// CORS
// ========================================

// FRONTEND_URL remains the primary frontend origin. CORS_ORIGINS can contain
// additional comma-separated origins (for example, a Vercel preview URL).
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:5173',
  ...(process.env.CORS_ORIGINS || '').split(','),
]
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (health checks, server-to-server calls).
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) {
        return callback(null, true);
      }

      return callback(new Error('Origin not allowed by CORS'));
    },
  }),
);

// ========================================
// JSON
// ========================================

app.use(express.json());

// ========================================
// MEMBERSHIP ROUTES
// ========================================

app.use('/api/members', memberRoutes);
app.use('/api/member-portal', memberPortalRoutes);

// ========================================
// ADMIN & STAFF AUTHENTICATION
// ========================================

app.use('/api/auth', authRoutes);

// ========================================
// HEALTH CHECK
// ========================================

app.get('/api/health/live', (req, res) => {
  return res.json({
    success: true,
    status: 'live',
    message: 'RipTides AI backend process is running.',
  });
});

async function readinessHandler(req, res) {
  try {
    const ready = await isDatabaseReady(getDatabase());
    if (!ready) {
      return res.status(503).json({
        success: false,
        status: 'not_ready',
        message: 'RipTides AI backend is not ready.',
      });
    }
    return res.json({
      success: true,
      status: 'ready',
      message: 'RipTides AI backend is ready.',
    });
  } catch {
    return res.status(503).json({
      success: false,
      status: 'not_ready',
      message: 'RipTides AI backend is not ready.',
    });
  }
}

app.get('/api/health', readinessHandler);
app.get('/api/health/ready', readinessHandler);

// ========================================
// RESERVATION AI
// ========================================

app.post('/api/reservation-ai', async (req, res) => {
  try {
    const {
      message,
      formData = {},
    } = req.body;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Please provide a message.',
      });
    }

    console.log('');
    console.log('================================');
    console.log('RESERVATION AI REQUEST');
    console.log('================================');
    console.log('Customer:', message);
    console.log('Current form:', formData);

    const result = await processReservationMessage(
      message,
      formData,
    );

    console.log('AI response:', result);

    return res.json({
      success: true,
      message: result.message,
      formData: result.formData,
    });

  } catch (error) {
    console.error('Reservation AI error:', error);

    return res.status(500).json({
      success: false,
      message:
        'The reservation assistant is temporarily unavailable.',
    });
  }
});

// ========================================
// 404
// ========================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
  });
});

// ========================================
// START SERVER
// ========================================

async function startServer() {
  try {
    await connectDatabase();
    startMembershipReminderScheduler();
    startMembershipEmailRetryScheduler();

    app.listen(PORT, () => {
      console.log('');
      console.log('========================================');
      console.log('       RipTides AI Backend');
      console.log('========================================');
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/api/health`);
      console.log(`AI: http://localhost:${PORT}/api/reservation-ai`);
      console.log(`Members: http://localhost:${PORT}/api/members`);
      console.log(`Auth: http://localhost:${PORT}/api/auth`);
      console.log('MongoDB: Connected');
      console.log('========================================');
      console.log('');
    });

  } catch (error) {
    console.error('Backend startup failed:', error.message);
    process.exit(1);
  }
}

startServer();
