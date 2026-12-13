/**
 * Socket.IO bootstrap.
 *
 * Only the HTTP server owns the Socket.IO instance; the Express app stays a
 * plain request/response app so supertest can boot it without a network port.
 * Every connection is authenticated with the same JWT as the REST API, and the
 * server decides which rooms the socket may join (never the client).
 */
const { Server } = require('socket.io');
const { verifyToken, COOKIE_NAME } = require('./utils/jwt');
const User = require('./models/User');

let io = null;

const parseCookie = (header = '') => {
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  });
  return out;
};

const tokenFromHandshake = (socket) => {
  const authToken = socket.handshake.auth?.token;
  if (authToken) return String(authToken).replace(/^Bearer\s+/i, '');
  const header = socket.handshake.headers?.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  const cookies = parseCookie(socket.handshake.headers?.cookie || '');
  return cookies[COOKIE_NAME] || null;
};

/** Initialises Socket.IO on the given http.Server. Returns the io instance. */
function initRealtime(httpServer) {
  if (io) return io;

  const origins = [
    ...new Set([
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'https://localhost',
      'capacitor://localhost',
      ...(process.env.CLIENT_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ]),
  ];

  io = new Server(httpServer, {
    cors: { origin: origins, credentials: true },
    path: process.env.SOCKET_PATH || '/socket.io',
    // Render / reverse proxies need polling + websocket upgrade.
    transports: ['polling', 'websocket'],
    pingTimeout: 25000,
    pingInterval: 20000,
  });

  io.use(async (socket, next) => {
    try {
      const token = tokenFromHandshake(socket);
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyToken(token);
      const user = await User.findById(payload.sub).select('_id role isActive name');
      if (!user || !user.isActive) return next(new Error('Account is not active'));
      socket.data.user = { id: String(user._id), role: user.role, name: user.name };
      return next();
    } catch (err) {
      return next(new Error('Invalid session'));
    }
  });

  io.on('connection', (socket) => {
    const { id, role } = socket.data.user;
    // Private room: only this user's server-side events go here.
    socket.join(`user:${id}`);
    if (role === 'ADMIN') socket.join('role:ADMIN');
    if (role === 'VOLUNTEER') socket.join('role:VOLUNTEER');
    if (role === 'NGO') socket.join('role:NGO');

    socket.emit('realtime:ready', { userId: id, role, serverTime: new Date().toISOString() });

    socket.on('ping:location', (ack) => {
      if (typeof ack === 'function') ack({ ok: true, serverTime: new Date().toISOString() });
    });

    socket.on('disconnect', () => {
      // Availability is managed by the REST toggle, not by the socket state,
      // so a dropped connection does not silently remove a volunteer.
    });
  });

  console.log('[realtime] Socket.IO ready');
  return io;
}

const getIO = () => io;

const emitToUser = (userId, event, payload) => {
  if (!io || !userId) return false;
  io.to(`user:${String(userId)}`).emit(event, payload);
  return true;
};

const emitToRole = (role, event, payload) => {
  if (!io) return false;
  io.to(`role:${role}`).emit(event, payload);
  return true;
};

const emitToAssignmentWatchers = (assignment, event, payload) => {
  if (!assignment) return;
  const ids = new Set(
    [assignment.volunteerId, assignment.ngoId, assignment.donorId]
      .filter(Boolean)
      .map((value) => String(value))
  );
  ids.forEach((id) => emitToUser(id, event, payload));
  emitToRole('ADMIN', event, payload);
};

module.exports = {
  initRealtime,
  getIO,
  emitToUser,
  emitToRole,
  emitToAssignmentWatchers,
};
