/** Plain sign-up error that names the field the API refused, instead of
 *  the API's generic "Invalid input". Pure, so it can be tested. */
export interface SignupIssue { path: string; message: string }

const FIELD_MESSAGES: Record<string, string> = {
  name: "Check your name: enter at least 2 letters.",
  mobile: "Check your mobile number: enter a 10-digit Nepali number starting 96, 97 or 98, for example 9841234567.",
  email: "Check your email address: it should look like you@example.com.",
  password: "Check your password: use at least 8 characters.",
  consent: "Please tick the terms/privacy consent to create your account.",
  address: "Check your address: one of the address boxes is too long or not valid.",
  referralCode: "Check your referral code: it is too long.",
};

export function signupErrorMessage(issues: SignupIssue[] | undefined, fallback: string): string {
  for (const issue of issues ?? []) {
    const field = String(issue.path ?? "").split(".")[0];
    if (FIELD_MESSAGES[field]) return FIELD_MESSAGES[field];
  }
  const first = issues?.[0];
  if (first?.path) return `Check ${first.path}: ${first.message}`;
  return fallback && fallback !== "Invalid input"
    ? fallback
    : "Some details are not right. Check the form and try again.";
}
