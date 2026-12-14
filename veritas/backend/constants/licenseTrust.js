/**
 * Trust anchor for Pro licenses.
 *
 * Every lease the license server hands out is signed with its Ed25519 private key, which
 * stays on that server (BILLING_LICENSE_SIGNING_KEY). Instances check the signature with the
 * public key below: nothing to configure on an instance, and a fake license server or a
 * hand-written activation file fails the check.
 *
 * Rotation: add the new public key at the front, ship it, then switch the server's key.
 */
export const VERITAS_BILLING_ORIGIN = "https://billing.veritas-msp.com";

export const LICENSE_LEASE_PUBLIC_KEYS = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEASWa06htTwNUWOD9J/FHb8D+GIdaioDdRaegb9XxiaVc=
-----END PUBLIC KEY-----
`,
];

export const LICENSE_LEASE_VERSION = 2;
export const LICENSE_LEASE_ALG = "ed25519";
export const LICENSE_LEASE_ISSUER = "veritas-billing";
