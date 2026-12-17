export function needsCheck(step?: string, status?: string) {
  return status === "check_needed" || step === "submit_unconfirmed" || step === "captcha_after_submit";
}
