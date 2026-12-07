require('dotenv').config();

const express = require('express');
const cors = require('cors');

const {
  processReservationMessage,
} = require('./src/services/reservationAI');

const {
  connectDatabase,
  getDatabase,
  closeDatabase,
} = require('./src/config/database');
const { isDatabaseReady } = require('./src/utils/healthChecks');

const memberRoutes = require('./src/routes/members');
const authRoutes = require('./src/routes/auth');
const memberPortalRoutes = require('./src/routes/memberPortal');
const {
  startMembershipReminderScheduler,
  stopMembershipReminderScheduler,
} = require('./src/services/membershipReminders');
const {
  startMembershipEmailRetryScheduler,
  stopMembershipEmailRetryScheduler,
} = require('./src/services/membershipEmail');

const app = express();
let httpServer = null;
let isShuttingDown = false;

// Render serves the API behind one trusted reverse-proxy hop. This allows
// rate-limit middleware to use the originating client IP from that proxy.
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5000;

// ========================================
// CORS
// ========================================

const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:5173',
  ...(process.env.CORS_ORIGINS || '').split(','),
]
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
  }),
);

app.use(express.json());

app.use('/api/members', memberRoutes);
app.use('/api/member-portal', memberPortalRoutes);
app.use('/api/auth', authRoutes);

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

app.post('/api/reservation-ai', async (req, res) => {
  try {
    const { message, formData = {} } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ success: false, message: 'Please provide a message.' });
    }

    console.log('');
    console.log('================================');
    console.log('RESERVATION AI REQUEST');
    console.log('================================');
    console.log('Customer:', message);
    console.log('Current form:', formData);

    const result = await processReservationMessage(message, formData);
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
      message: 'The reservation assistant is temporarily unavailable.',
    });
  }
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
  });
});

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.info(`Received ${signal}; starting graceful shutdown.`);

  const serverClosed = httpServer
    ? new Promise((resolve) => httpServer.close(resolve))
    : Promise.resolve();

  const stopBackgroundWork = Promise.all([
    stopMembershipReminderScheduler(),
    stopMembershipEmailRetryScheduler(),
  ]);

  let timeoutHandle;
  const timeout = new Promise((resolve) => {
    timeoutHandle = setTimeout(() => resolve(false), 10 * 1000);
    timeoutHandle.unref();
  });

  const completedGracefully = await Promise.race([
    Promise.all([serverClosed, stopBackgroundWork]).then(() => true),
    timeout,
  ]);

  clearTimeout(timeoutHandle);

  if (!completedGracefully) {
    console.error('Graceful shutdown deadline reached; closing remaining HTTP connections.');
    httpServer?.closeAllConnections?.();
  }

  try {
    await closeDatabase();
  } catch (error) {
    console.error('MongoDB shutdown error:', error.message);
  }

  console.info('Graceful shutdown complete.');
  process.exit(completedGracefully ? 0 : 1);
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });

async function startServer() {
  try {
    await connectDatabase();
    if (isShuttingDown) {
      await closeDatabase();
      return;
    }

    startMembershipReminderScheduler();
    startMembershipEmailRetryScheduler();

    httpServer = app.listen(PORT, () => {
      console.log('');
      console.log('========================================');
      console.log('       RipTides AI Backend');
      console.log('========================================');
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/api/health/ready`);
      console.log(`Liveness: http://localhost:${PORT}/api/health/live`);
      console.log(`AI: http://localhost:${PORT}/api/reservation-ai`);
      console.log(`Members: http://localhost:${PORT}/api/members`);
      console.log(`Auth: http://localhost:${PORT}/api/auth`);
      console.log('MongoDB: Connected');
      console.log('========================================');
      console.log('');
    });
  } catch (error) {
    console.error('Backend startup failed:', error.message);
    await closeDatabase().catch((closeError) => {
      console.error('MongoDB cleanup after startup failure failed:', closeError.message);
    });
    process.exit(1);
  }
}

startServer();
