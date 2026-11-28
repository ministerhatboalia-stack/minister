/**
 * SR Electronics Park / Minister Order Code Generator
 * Powered by Gemini
 */

const SAFE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUXYZ";
const CODE_REGEX =
  /^(?<prefix>[A-Z]{2,8})-(?<date>\d{8})-(?<random>[23456789ABCDEFGHJKMNPQRSTUXYZ]{4,16})-(?<check>[23456789ABCDEFGHJKMNPQRSTUXYZ])$/;

function computeLuhnModNCheck(payload, alphabet = SAFE_ALPHABET) {
  const n = alphabet.length;
  const charToVal = new Map();
  for (let i = 0; i < n; i++) {
    charToVal.set(alphabet[i], i);
  }

  let total = 0;
  for (let index = 0; index < payload.length; index++) {
    const ch = payload[payload.length - 1 - index];
    const baseVal = charToVal.get(ch);
    if (baseVal === undefined) {
      throw new Error(`Invalid character '${ch}' in payload.`);
    }
    let val = baseVal;
    if (index % 2 === 0) {
      val *= 2;
      if (val >= n) {
        val = Math.floor(val / n) + (val % n);
      }
    }
    total = (total + val) % n;
  }

  const checkVal = (n - total) % n;
  return alphabet[checkVal];
}

function getRandomSafeChars(length, alphabet = SAFE_ALPHABET) {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function formatUtcDate(dateObj = new Date()) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) {
    throw new Error("Invalid date provided to formatUtcDate.");
  }
  const year = dateObj.getUTCFullYear();
  const month = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

/**
 * Generates an order code like: MIN-20261128-7K9M2P-X
 */
export function generateOrderCode({ prefix = "MIN", randomLength = 6, date = new Date() } = {}) {
  const cleanPrefix = String(prefix ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2,8}$/.test(cleanPrefix)) {
    throw new Error("Prefix must be 2 to 8 ASCII letters (A-Z).");
  }
  if (!Number.isInteger(randomLength) || randomLength < 4 || randomLength > 16) {
    throw new Error("randomLength must be an integer between 4 and 16.");
  }

  const dateStr = formatUtcDate(date);
  const randomPart = getRandomSafeChars(randomLength);
  const checkChar = computeLuhnModNCheck(`${dateStr}${randomPart}`);

  return `${cleanPrefix}-${dateStr}-${randomPart}-${checkChar}`;
}

/**
 * Validates and parses an order code.
 */
export function validateOrderCode(code) {
  const normalized = String(code ?? "").trim().toUpperCase();
  const match = CODE_REGEX.exec(normalized);
  if (!match || !match.groups) {
    return { valid: false, reason: "Invalid order code format." };
  }

  const { prefix, date: dateStr, random: randomPart, check: checkChar } = match.groups;

  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(4, 6));
  const day = Number(dateStr.slice(6, 8));
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return { valid: false, reason: "Invalid calendar date in order code." };
  }

  const expectedCheck = computeLuhnModNCheck(`${dateStr}${randomPart}`);
  if (checkChar !== expectedCheck) {
    return { valid: false, reason: "Checksum verification failed." };
  }

  return {
    valid: true,
    code: normalized,
    prefix,
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    randomPart,
    checkChar,
  };
}
