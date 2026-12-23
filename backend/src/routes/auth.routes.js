const express = require('express');
const { signup, login, getMe, logout } = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const loginRateLimiter = createRateLimiter({
  windowSeconds: 15 * 60,
  maxAttempts: 5,
  keyPrefix: 'rl:login',
});

router.post('/signup', signup);
router.post('/login', loginRateLimiter, login);
router.get('/me', authenticate, getMe);
router.post('/logout', authenticate, logout);

module.exports = router;
