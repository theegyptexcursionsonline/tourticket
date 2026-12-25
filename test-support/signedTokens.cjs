/**
 * Stand-in for lib/jwt in database tests. The token library ships only as ES
 * modules, which Jest cannot load; this keeps the same promises with Node's own
 * crypto: signed, dated, expiring, and refused when altered.
 */
const { createHmac, randomBytes } = require('node:crypto');
const key = randomBytes(32);
const mac = (body) => createHmac('sha256', key).update(body).digest('base64url');
const SECONDS = { m: 60, h: 3600, d: 86400 };

exports.signToken = async (payload, options = {}) => {
  const [, amount, unit] = /^(\d+)([mhd])$/.exec(options.expiresIn || '2h');
  const iat = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iat, ...payload, exp: iat + Number(amount) * SECONDS[unit] })).toString('base64url');
  return `${body}.${mac(body)}`;
};
exports.verifyToken = async (token) => {
  const [body, signature] = String(token).split('.');
  if (!signature || signature !== mac(body)) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  return payload.exp > Date.now() / 1000 ? payload : null;
};
