const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/respond');
const { signToken, cookieOptions, COOKIE_NAME } = require('../utils/jwt');
const { notifyAdmins } = require('../services/notificationService');

// Public registration is limited to these roles. Administrator accounts are
// created only by scripts/createAdmin.js so nobody can grant themselves access.
const PUBLIC_ROLES = ['DONOR', 'NGO', 'VOLUNTEER'];

const issueSession = (res, user) => {
  const token = signToken(user);
  res.cookie(COOKIE_NAME, token, cookieOptions());
  return token;
};

/**
 * POST /api/auth/register
 * Public registration for DONOR, NGO and VOLUNTEER accounts.
 * ADMIN is intentionally excluded (use scripts/createAdmin.js).
 */
const register = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role, address, city, organizationName, organizationDescription, donorCategory } = req.body;

  if (!PUBLIC_ROLES.includes(role)) {
    throw ApiError.badRequest('Choose a valid account type: Food Donor, NGO or Volunteer');
  }
  if (role === 'NGO' && !organizationName) {
    throw ApiError.badRequest('Organization name is required for NGO accounts', [
      { field: 'organizationName', message: 'Organization name is required for NGO accounts' },
    ]);
  }

  const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (existing) throw ApiError.conflict('An account with this email already exists');

  const passwordHash = await bcrypt.hash(password, 10);

  const user = await User.create({
    name,
    email,
    passwordHash,
    phone,
    role,
    address: address || '',
    city,
    organizationName: role === 'NGO' ? organizationName : '',
    organizationDescription: role === 'NGO' ? organizationDescription || '' : '',
    donorCategory: role === 'DONOR' ? donorCategory || 'Household' : '',
    verificationStatus: role === 'NGO' ? 'PENDING' : 'NOT_REQUIRED',
  });

  await notifyAdmins({
    title: `New ${role.toLowerCase()} registration`,
    message: `${user.name} (${user.email}) created a ${role.toLowerCase()} account.`,
    type: 'ACCOUNT',
  });

  const token = issueSession(res, user);
  return ok(res, { user, token }, 'Account created successfully', 201);
});

/**
 * POST /api/auth/login
 * One generic error message is returned for unknown email and wrong password
 * so the endpoint cannot be used to enumerate accounts.
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+passwordHash');
  const invalid = ApiError.unauthorized('Invalid email or password');
  if (!user) throw invalid;

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) throw invalid;

  if (!user.isActive) {
    throw ApiError.forbidden('This account has been deactivated. Contact the administrator.');
  }

  const token = issueSession(res, user);
  return ok(res, { user, token }, 'Logged in successfully');
});

/** POST /api/auth/logout */
const logout = asyncHandler(async (req, res) => {
  const { maxAge, ...options } = cookieOptions();
  res.clearCookie(COOKIE_NAME, options);
  return ok(res, null, 'Logged out successfully');
});

/** GET /api/auth/me */
const me = asyncHandler(async (req, res) => ok(res, { user: req.user }, 'OK'));

module.exports = { register, login, logout, me };
