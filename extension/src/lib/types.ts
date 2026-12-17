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
  files?: {cv:string;letter?:string};
  cvName: string;
  letterName?: string;
  cvLines: string[];
  answers: Record<string,string>;
  facts?: import("../../../src/lib/answerBank.ts").AnswerFacts;
  coverLetterText?: string;
  profile: Profile;
  resume?: boolean;
}

export interface ApplyStatus {
  jobId: string;
  status: "filling" | "needs_you" | "filled_dry_run" | "check_needed" | "submitted" | "skipped";
  questions?: string[];
  manual?: boolean;
  draft?: string;
  pauseReason?: PauseReason;
  pauseLabel?: string;
  pausedField?: string;
  proofUrl?: string;
  proofText?: string;
  error?: string;
}

// Messages from site page → extension background (via externally_connectable)
export type SiteMessage =
  | { type: "JH_CONNECT"; token: string; userId: string; deviceId: string }
  | { type: "JH_APPLY"; job: JobApplyRequest }
  | { type: "JH_STATUS_REQUEST"; jobId: string }
  | { type: "JH_DISCONNECT" };

// Messages from extension → site page (via chrome.tabs.sendMessage)
export type ExtMessage =
  | { type: "JH_CONNECTED"; deviceId: string }
  | { type: "JH_STATUS"; status: ApplyStatus }
  | { type: "JH_ERROR"; error: string };

// Messages within extension (background ↔ content script)
export type InternalMessage =
  | { type: "JH_DO_APPLY"; job: JobApplyRequest }
  | { type: "JH_APPLY_STATUS"; status: ApplyStatus }
  | { type: "JH_PAUSE"; jobId: string; reason: PauseReason; label: string; fieldHtml?: string }
  | { type: "JH_SUBMIT_REAL"; jobId: string };
