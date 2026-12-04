/**
 * The text file a person downloads with their recovery codes (Sign-in security): what they are, how to use them, and
 * the codes, one per line. Made in the browser from the codes on screen; nothing else about the account is in it.
 */
export function recoveryCodesFile(codes: string[], brand: string, made: Date): string {
  const day = made.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return [
    `${brand} recovery codes`,
    `Made on ${day}. Getting new codes makes these stop working.`,
    "",
    "Each code signs you in once if you cannot use your authenticator app:",
    "type it where the sign-in asks for the code from your app.",
    "Keep this file somewhere safe, away from your phone. Never send it to anyone.",
    "",
    ...codes,
    "",
  ].join("\r\n");
}
