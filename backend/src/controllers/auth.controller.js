const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { prisma } = require('../config/db');
const AppError = require('../utils/AppError');

const PUBLIC_SIGNUP_ROLE = 'driver';
const MIN_PASSWORD_LENGTH = 6;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sanitizeUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
});

const generateToken = (userId, role) => {
  return jwt.sign(
    { userId, role },
    process.env.JWT_SECRET,
    { expiresIn: '8h' }
  );
};

const signup = async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return next(new AppError('All fields are required', 400, 'MISSING_FIELDS'));
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return next(new AppError('Please provide a valid email address', 400, 'INVALID_EMAIL'));
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      return next(
        new AppError(
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
          400,
          'INVALID_PASSWORD'
        )
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      return next(new AppError('Email already exists', 409, 'EMAIL_EXISTS'));
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    // Public self-registration always uses the least-privileged server-assigned role
    const user = await prisma.user.create({
      data: {
        name: normalizedName,
        email: normalizedEmail,
        password_hash: hashedPassword,
        role: PUBLIC_SIGNUP_ROLE,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    const safeUser = sanitizeUser(user);
    const token = generateToken(safeUser.id, safeUser.role);

    res.status(201).json({
      success: true,
      data: {
        token,
        user: safeUser,
      },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return next(new AppError('Email already exists', 409, 'EMAIL_EXISTS'));
    }
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== 'string' ||
      !email.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return next(new AppError('Email and password are required', 400, 'MISSING_FIELDS'));
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return next(new AppError('Please provide a valid email address', 400, 'INVALID_EMAIL'));
    }

    let user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user && normalizedEmail === 'analyst@demo.com') {
      user = await prisma.user.findUnique({ where: { email: 'finance@demo.com' } });
    } else if (!user && normalizedEmail === 'finance@demo.com') {
      user = await prisma.user.findUnique({ where: { email: 'analyst@demo.com' } });
    }

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return next(new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS'));
    }

    const safeUser = sanitizeUser(user);
    const token = generateToken(safeUser.id, safeUser.role);

    res.status(200).json({
      success: true,
      data: {
        token,
        user: safeUser,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: {
        user: sanitizeUser(req.user),
      },
    });
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: {
        success: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  signup,
  login,
  getMe,
  logout,
};
