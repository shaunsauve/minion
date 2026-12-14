// PHONE-CERT (docs/specs/minion-companion.md CP3, open question 5): one self-signed ECDSA P-256 certificate, 10 years, made with node's crypto for the keys and
// a hand-written DER writer for the X.509 wrapper (no openssl, no dependency). The phone pins its SHA-256 fingerprint from the QR, so nothing here has to satisfy
// a certificate authority or a hostname: the subject is only a label. The key file is 0600.
// See also:
//   tray/plugins/phone/server.mjs - the HTTPS listener this certificate is served by. tray/plugins/phone/index.mjs - loads or creates it on first turn-on.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const len = (n) => (n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]));
const der = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(body.length), body]); };
const SEQ = (...p) => der(0x30, ...p), SET = (...p) => der(0x31, ...p);
const OID_ECDSA_SHA256 = Buffer.from("06082a8648ce3d040302", "hex"); // 1.2.840.10045.4.3.2
const OID_CN = Buffer.from("0603550403", "hex"); // 2.5.4.3
const name = (cn) => SEQ(SET(SEQ(OID_CN, der(0x0c, Buffer.from(cn, "utf8")))));
const utc = (d) => der(0x17, Buffer.from(d.toISOString().replace(/^\d\d(\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d).*$/, "$1$2$3$4$5$6Z")));

// -> {certPem, keyPem, fingerprint (lowercase hex SHA-256 of the DER certificate)}
export function makeCertificate({ cn = "Minion", now = new Date(), years = 10 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01; // positive, and no leading zero byte, so the INTEGER is minimal
  const end = new Date(now); end.setUTCFullYear(end.getUTCFullYear() + years);
  const subject = name(cn);
  const tbs = SEQ(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial), SEQ(OID_ECDSA_SHA256), subject, SEQ(utc(now), utc(end)), subject,
    publicKey.export({ type: "spki", format: "der" }),
  );
  const sig = crypto.sign("sha256", tbs, { key: privateKey, dsaEncoding: "der" });
  const cert = SEQ(tbs, SEQ(OID_ECDSA_SHA256), der(0x03, Buffer.concat([Buffer.from([0]), sig])));
  const pem = (label, buf) => `-----BEGIN ${label}-----\n${buf.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END ${label}-----\n`;
  return {
    certPem: pem("CERTIFICATE", cert), keyPem: privateKey.export({ type: "pkcs8", format: "pem" }),
    fingerprint: crypto.createHash("sha256").update(cert).digest("hex"),
  };
}

export const fingerprintOf = (certPem) => new crypto.X509Certificate(certPem).fingerprint256.replace(/:/g, "").toLowerCase();

// Made on first turn-on and kept: the phones hold its fingerprint, so a new certificate would unpair every one of them.
export function loadOrCreate(dir, opts = {}) {
  const c = path.join(dir, "cert.pem"), k = path.join(dir, "key.pem");
  try {
    const certPem = fs.readFileSync(c, "utf8"), keyPem = fs.readFileSync(k, "utf8");
    return { certPem, keyPem, fingerprint: fingerprintOf(certPem) };
  } catch { /* none yet, or unreadable: make one */ }
  const made = makeCertificate(opts);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(k, made.keyPem, { mode: 0o600 });
  fs.chmodSync(k, 0o600);
  fs.writeFileSync(c, made.certPem, { mode: 0o644 });
  return made;
}
