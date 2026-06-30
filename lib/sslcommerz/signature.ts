import crypto from "crypto";

/**
 * Verifies the integrity of the SSLCommerz IPN payload using the MD5 hash signature.
 * Reconstructs the hash using the fields listed in verify_key and the store password.
 */
export function verifyIPNSignature(payload: any, storePasswordPlain: string): boolean {
  try {
    const verifySign = payload.verify_sign;
    const verifyKey = payload.verify_key;

    if (!verifySign || !verifyKey) {
      return false;
    }

    // Split the verify_key parameter to find the fields used in hashing
    const keys = verifyKey.split(",");
    
    // MD5 hash of the plaintext store password is used in the signature string
    const storePasswdMd5 = crypto.createHash("md5").update(storePasswordPlain).digest("hex");

    const fullPayload = { ...payload, store_passwd: storePasswdMd5 };
    const allKeys = [...keys, "store_passwd"];

    // Sort all parameter keys alphabetically
    allKeys.sort();

    // Construct the parameter string: key1=value1&key2=value2&...
    const queryParts: string[] = [];
    for (const key of allKeys) {
      if (key in fullPayload) {
        queryParts.push(`${key}=${fullPayload[key]}`);
      }
    }

    const constructedString = queryParts.join("&");
    const generatedSign = crypto.createHash("md5").update(constructedString).digest("hex");

    return generatedSign.toLowerCase() === verifySign.toLowerCase();
  } catch (err) {
    console.error("IPN Signature verification failed:", err);
    return false;
  }
}
