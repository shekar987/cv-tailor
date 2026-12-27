// Shared types for the Jobhuntz Chrome extension (AA-6)

export type FieldKey =
  | "first_name"
  | "last_name"
  | "email"
  | "phone"
  | "location"
  | "linkedin"
  | "website"
  | "github"
  | "portfolio"
  | "resume"
  | "cover_letter"
  | "pronouns"
  | "notice_period"
  | "unknown";

export type PauseReason =
  | "sensitive_question"
  | "free_text_question"
  | "captcha"
  | "sign_in_wall"
  | "file_upload_error"
  | "unknown_field";

export interface FieldMatch {
  key: FieldKey;
  confidence: "exact" | "high" | "low";
}

export interface ExtCredential {
  origin: string;
  token: string;
  userId: string;
  deviceId: string;
  expiresAt: number; // unix ms
}

export interface Profile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  github?: string;
  website?: string;
  noticePeriod?: string;
  rightToWork?: string;
  sponsorship?: string;
}

export interface JobApplyRequest {
  jobId: string;
  jobUrl: string;
  userId: string;
  files?: { cv: string; letter?: string };
  cvName: string;
  letterName?: string;
  cvLines: string[];
  answers: Record<string, string>;
  facts?: import("../../../src/lib/answerBank.ts").AnswerFacts;
  coverLetterText?: string;
  profile: Profile;
  resume?: boolean;
  /** Set only after the user pressed Send on the review of this exact form. */
  send?: boolean;
  /** The notices shown on that review. No other notice may be accepted. */
  consents?: import("./formReview.ts").Consent[];
  /** The answers shown on that review. */
  approved?: import("./formReview.ts").Filled[];
  /** The advert is a UK job, so "the country of this role" means the UK. */
  uk?: boolean;
  decisions?: import("./formReview.ts").ReviewDecision[];
}

export interface ApplyStatus {
  jobId: string;
  status: "filling" | "needs_you" | "filled_dry_run" | "check_needed" | "submitted" | "skipped";
  questions?: string[];
  review?: import("./formReview.ts").FormReview;
  pauseReason?: PauseReason;
  pauseLabel?: string;
  pausedField?: string;
  proofUrl?: string;
  proofText?: string;
  error?: string;
}

// Messages from site page → extension background (via externally_connectable)
export type SiteMessage =
  | { type: "JH_CONNECT" }
  | { type: "JH_PAIRED" }
  | { type: "JH_PRACTICE" }
  | { type: "JH_APPLY"; job: JobApplyRequest }
  | { type: "JH_SHOW"; jobId: string; panel?: { title:string; url:string; cv:boolean; letter:boolean } }
  | { type: "JH_SHOW"; jobId: string; tabId:number; request:string; answers:import("../../../src/lib/agent/sidePanel.ts").PanelAnswer[] }
  | { type: "JH_DISCONNECT"; deviceId: string };
