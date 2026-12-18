const argon2 = require('argon2');

function argonOptions() {
  return {
    type: argon2.argon2id,
    memoryCost: Number(process.env.ARGON2_MEMORY_COST || 19456),
    timeCost: Number(process.env.ARGON2_TIME_COST || 2),
    parallelism: Number(process.env.ARGON2_PARALLELISM || 1),
  };
}

async function hashPassword(password) {
  return argon2.hash(password, argonOptions());
}

async function verifyPassword(password, passwordHash) {
  try {
    return await argon2.verify(passwordHash, password);
  } catch (err) {
    return false;
  }
}

let dummyHashPromise;

function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('not-a-real-user-password');
  }
  return dummyHashPromise;
}

module.exports = {
  hashPassword,
  verifyPassword,
  getDummyHash,
};
