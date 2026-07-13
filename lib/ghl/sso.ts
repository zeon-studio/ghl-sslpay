import crypto from "crypto";

const GHL_SSO_KEY = process.env.GHL_SSO_KEY;

// GHL's decrypted user context: activeLocation is a flat location-id string,
// not a nested { id } object — https://marketplace.gohighlevel.com/docs/other/user-context-marketplace-apps
export interface GHLUserContext {
  userId: string;
  companyId: string;
  activeLocation?: string;
  userRole?: string;
  role?: string;
  type?: string;
}

/**
 * Decrypts the GoHighLevel SSO token which uses AES-256-CBC and the
 * OpenSSL-compatible "Salted__" key derivation format (EVP_BytesToKey).
 */
export function decryptSSOToken(encryptedBase64: string): GHLUserContext {
  if (!GHL_SSO_KEY) {
    throw new Error("GHL_SSO_KEY environment variable is not defined");
  }

  const ciphertextWithSalt = Buffer.from(encryptedBase64, "base64");

  // OpenSSL format: "Salted__" (8 bytes) + 8-byte salt + encrypted payload
  if (ciphertextWithSalt.toString("ascii", 0, 8) !== "Salted__") {
    throw new Error("Invalid GHL SSO ciphertext format (missing Salted__ prefix)");
  }

  const salt = ciphertextWithSalt.subarray(8, 16);
  const ciphertext = ciphertextWithSalt.subarray(16);

  // Derive key (32 bytes) and IV (16 bytes) using EVP_BytesToKey (MD5 digest)
  let concatenatedHashes = Buffer.alloc(0);
  let currentHash = Buffer.alloc(0);
  const passwordBuffer = Buffer.from(GHL_SSO_KEY, "utf8");

  const keyLen = 32;
  const ivLen = 16;

  while (concatenatedHashes.length < keyLen + ivLen) {
    const hash = crypto.createHash("md5");
    hash.update(currentHash);
    hash.update(passwordBuffer);
    hash.update(salt);
    currentHash = hash.digest();
    concatenatedHashes = Buffer.concat([concatenatedHashes, currentHash]);
  }

  const derivedKey = concatenatedHashes.subarray(0, keyLen);
  const derivedIv = concatenatedHashes.subarray(keyLen, keyLen + ivLen);

  const decipher = crypto.createDecipheriv("aes-256-cbc", derivedKey, derivedIv);
  let decrypted = decipher.update(ciphertext);
  decrypted = Buffer.concat([decrypted, decipher.final()]);

  return JSON.parse(decrypted.toString("utf8"));
}
