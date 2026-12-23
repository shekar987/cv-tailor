// Tests for src/lib/honestyGate.ts (JH-6, 25 Nov 2026).
// All profiles are fictional.

import { test } from "node:test";
import assert from "node:assert/strict";
import { honestyGate, type HonestyDoc } from "../src/lib/honestyGate.ts";

// A minimal HonestyDoc with everything empty except what the test sets.
function doc(overrides: Partial<HonestyDoc> = {}): HonestyDoc {
  return {
    summary: "",
    skills: "",
    experience: "",
    projects: {},
    coverLetter: "",
    ...overrides,
  };
}

// ── Test 1: Availability claims stripped from experience ─────────────────────

test("availability claim in experience bullet is stripped and reported in removed", () => {
  const result = honestyGate({
    sections: doc({
      experience:
        "Built payment gateway for Cobalt Finance; available immediately for roles in fintech",
    }),
    masterCv: "Built payment gateway for Cobalt Finance",
  });

  assert.ok(
    !result.sections.experience.includes("available immediately"),
    "availability phrase should be gone from experience",
  );
  assert.ok(
    result.removed.some((r) => /available immediately/i.test(r)),
    "removed should mention the stripped line",
  );
});

// ── Test 2: Availability claims stripped from projects ───────────────────────

test("availability claim in project bullet is stripped and reported in removed", () => {
  const result = honestyGate({
    sections: doc({
      projects: {
        "0": ["Led data pipeline rebuild at Vanta Analytics; can start any role within 1 week"],
      },
    }),
    masterCv: "Led data pipeline rebuild at Vanta Analytics",
  });

  const allBullets = result.sections.projects["0"] ?? [];
  assert.ok(
    allBullets.every((b) => !/can start/i.test(b)),
    "availability phrase should be gone from project bullets",
  );
  assert.ok(
    result.removed.some((r) => /can start/i.test(r)),
    "removed should mention the stripped bullet",
  );
});

// ── Test 3: Allowed availability sentence is NOT stripped ────────────────────

test("the exact allowed availability sentence is preserved in summary", () => {
  const allowed = "Available immediately for full-time employment.";
  const result = honestyGate({
    sections: doc({
      summary: `Full-stack developer at Meridian Labs. ${allowed}`,
    }),
    masterCv: "Full-stack developer at Meridian Labs",
    allowedAvailabilitySentence: allowed,
  });

  assert.ok(
    result.sections.summary.includes(allowed),
    "allowed availability sentence must survive",
  );
  assert.ok(
    !result.removed.some((r) => r === allowed),
    "allowed sentence must not appear in removed",
  );
});

// ── Test 4: Unsupported figure flagged (not removed) ─────────────────────────

test("a figure not in master CV is flagged in blocked but bullet is kept", () => {
  const bullet = "Reduced deployment time by 150%";
  const result = honestyGate({
    sections: doc({
      experience: bullet,
    }),
    masterCv: "Reduced deployment time significantly",
  });

  // Bullet must still be present.
  assert.ok(
    result.sections.experience.includes(bullet),
    "bullet with unsupported figure must still be in output",
  );
  // 150 must be flagged.
  assert.ok(
    result.blocked.some((b) => b.includes("150")),
    `blocked should mention unsupported figure 150, got: ${JSON.stringify(result.blocked)}`,
  );
});

// ── Test 5: Figure in master CV is not flagged ───────────────────────────────

test("figures that appear in master CV do not appear in blocked", () => {
  const result = honestyGate({
    sections: doc({
      experience: "Cut deploy time from 40 to 8 minutes",
    }),
    masterCv: "Reduced deployment time by 40 minutes to 8 at Hexon Systems",
  });

  // No entry in blocked that mentions 150 (a different number), and nothing about 40 or 8.
  assert.ok(
    result.blocked.every((b) => !/unsupported figure in experience.*\b(40|8)\b/i.test(b)),
    `figures 40 and 8 from master CV should not be flagged, got: ${JSON.stringify(result.blocked)}`,
  );
});

// ── Test 6: Pinned bullet that survived is not flagged ───────────────────────

test("a pinned bullet present in experience output is not in blocked", () => {
  const pinned = "Built idempotent Stripe payment integration at Cobalt Finance";
  const result = honestyGate({
    sections: doc({
      experience: pinned,
    }),
    masterCv: pinned,
    pinnedTexts: [pinned],
  });

  assert.ok(
    !result.blocked.some((b) => /pinned bullet missing/i.test(b)),
    "pinned bullet that survived should not be flagged",
  );
});

// ── Test 7: Pinned bullet that was dropped is flagged ────────────────────────

test("a pinned bullet absent from all output sections is flagged in blocked", () => {
  const pinned = "Built idempotent Stripe payment integration at Cobalt Finance";
  const result = honestyGate({
    sections: doc({
      // The pinned text is NOT in any section — imagine a rewrite removed it.
      experience: "Worked on payment systems at Cobalt Finance",
    }),
    masterCv: pinned,
    pinnedTexts: [pinned],
  });

  assert.ok(
    result.blocked.some((b) => /pinned bullet missing/i.test(b)),
    `blocked should report the missing pinned bullet, got: ${JSON.stringify(result.blocked)}`,
  );
  assert.ok(
    result.blocked.some((b) => b.includes("Built idempotent Stripe")),
    "blocked entry should include the start of the pinned text",
  );
});

// ── Test 8: Retired claims re-applied in gate ────────────────────────────────

test("retired phrases are removed from summary and reported in removed", () => {
  const result = honestyGate({
    sections: doc({summary: "I write tests. Open to relocation."}),
    masterCv: "I write tests. Open to relocation.",
    retiredClaims: [{phrase: "Open to relocation", replacement: null}],
  });
  assert.equal(result.sections.summary, "I write tests.");
  assert.deepEqual(result.removed, ["Open to relocation"]);
});

test("a ruled-out title in a summary stays intact for review", () => {
  const result = honestyGate({
    sections: doc({
      summary:
        "Research Assistant, AI and Full-Stack with three years of experience at Vanta Systems.",
    }),
    masterCv:
      "Research Assistant, AI and Full-Stack with three years of experience at Vanta Systems",
    retiredClaims: [{ phrase: "Research Assistant, AI and Full-Stack", replacement: null }],
  });

  assert.equal(result.sections.summary, "Research Assistant, AI and Full-Stack with three years of experience at Vanta Systems.");
  assert.deepEqual(result.blocked, ["Research Assistant, AI and Full-Stack"]);
  assert.deepEqual(result.removed, []);
});

// ── Extra: availability NOT stripped from other non-availability text ─────────

test("non-availability content in experience is preserved", () => {
  const bullet = "Architected Vanta Finance's real-time payments platform";
  const result = honestyGate({
    sections: doc({ experience: bullet }),
    masterCv: bullet,
  });

  assert.equal(result.sections.experience, bullet);
  assert.equal(result.removed.length, 0);
  assert.equal(result.blocked.length, 0);
});

// ── Extra: availability in cover letter is stripped ──────────────────────────

test("availability in cover letter sentence is stripped", () => {
  const result = honestyGate({
    sections: doc({
      coverLetter:
        "I am excited to apply for this role at Cobalt Finance. I am available immediately and ready to start.",
    }),
    masterCv: "Excited to apply for roles in fintech",
  });

  assert.ok(
    !result.sections.coverLetter.includes("available immediately"),
    "availability should be stripped from cover letter",
  );
  assert.ok(
    result.removed.length > 0,
    "removed should be non-empty",
  );
});

test("immediate availability cannot erase work or leave broken prose", () => {
  const { sections } = honestyGate({
    masterCv: "Engineer at North Mill",
    sections: doc({
      summary: "Immediately available, I build Python tools. Available immediately.",
      experience: "- Delivered 12 SQL reports, available immediately.",
      projects: { demo: ["Built 3 APIs and immediately available."] },
      coverLetter: "I am immediately available and have shipped 4 apps. I am available immediately for full-time employment.",
    }),
  });
  assert.equal(sections.summary, "I build Python tools.");
  assert.equal(sections.experience, "- Delivered 12 SQL reports.");
  assert.deepEqual(sections.projects.demo, ["Built 3 APIs."]);
  assert.equal(sections.coverLetter, "I have shipped 4 apps.");
});

test("immediate wording requires explicit user text, including in a generated closing line", async () => {
  const { generatedText } = await import("../src/lib/generatedText.ts");
  const claim = "Available immediately for full-time employment.";
  assert.equal(generatedText(claim, "Engineer"), "");
  assert.equal(generatedText(claim, "Profile: immediately available"), claim);
  assert.equal(generatedText("I build tools and am immediately available.", ""), "I build tools.");
  assert.equal(generatedText("I am immediately available and keen to join.", ""), "I am keen to join.");
  assert.equal(generatedText("Available immediately. Built 9 tools.", ""), "Built 9 tools.");
});

test("six bullets and hand edits survive polish, availability cleanup and dash formatting", async () => {
  const { applyPolishedLines } = await import("../src/lib/browserAi/polish.ts");
  const bullets = ["Built 6 Python services", "Maintained 4 SQL views", "Wrote 9 React tests",
    "Migrated 3 AWS queues", "Supported 7 releases", "Reviewed 5 APIs"];
  const header = "Backend Engineer \u2014 North Mill | 2022 \u2013 2024";
  const masterCv = [header, ...bullets.map(b => "- " + b)].join("\n");
  const live = masterCv.replace("4 SQL views", "4 SQL views by hand");
  const polish = applyPolishedLines("", live, [{
    original: bullets[0], polished: "Built 6 Python services \u2014 for payments", kept: true,
  }]);
  const { sections } = honestyGate({ masterCv, sections: doc({
    summary: "Engineer \u2014 Python. Immediately available.",
    experience: polish.experience + ", available immediately.",
    projects: { api: ["Shipped 2 tools \u2014 in Go"] },
    coverLetter: "I write SQL \u2014 and Python. Available immediately.",
  }) });
  assert.equal(sections.experience, [
    "Backend Engineer | North Mill | 2022 \u2013 2024",
    "- Built 6 Python services, for payments", "- Maintained 4 SQL views by hand",
    ...bullets.slice(2, 5).map(b => "- " + b), "- Reviewed 5 APIs.",
  ].join("\n"));
  assert.equal(sections.summary, "Engineer, Python.");
  assert.equal(sections.coverLetter, "I write SQL, and Python.");
  assert.deepEqual(sections.projects.api, ["Shipped 2 tools, in Go"]);
  assert.equal(masterCv, [header, ...bullets.map(b => "- " + b)].join("\n"));
});

test("headline separators, dates and paired prose dashes use distinct punctuation", async () => {
  const { generatedText } = await import("../src/lib/generatedText.ts");
  assert.equal(generatedText("Engineer \u2014 Python", "", "headline"), "Engineer | Python");
  assert.equal(generatedText("2022 \u2014 2024", ""), "2022 \u2013 2024");
  assert.equal(generatedText("Built tools \u2014 including APIs \u2014 in Go.", ""), "Built tools, including APIs, in Go.");
});

test("availability cleanup leaves work bullets alone and stray dashes vanish", async () => {
  const { generatedText } = await import("../src/lib/generatedText.ts");
  for (const kept of ["Made data immediately available to 40 users", "- Made reports available immediately after close",
    "Made dashboards searchable and immediately available to staff", "Responded immediately to 12 incidents"]) {
    assert.equal(generatedText(kept, ""), kept);
  }
  assert.equal(generatedText("Python engineer available immediately for full-time work.", ""), "Python engineer.");
  assert.equal(generatedText("\u2014 Built tools \u2014.", ""), "Built tools.");
  assert.equal(generatedText("06/2022 \u2014 05/2024", "", "experience"), "06/2022 \u2013 05/2024");
});

test("an excluded phrase cannot erase a numbered bullet or change a job header", () => {
  const header = "Engineer | AssetGuard+ | 2022 – Present";
  const bullet = "• Led AssetGuard+ and cut downtime by 15%.";
  const second = "• Cut errors by 40%. Available immediately.";
  const gate = honestyGate({sections:doc({experience: [header, bullet, second].join("\n"),
    projects: {0: [bullet, second]}}), masterCv: [header, bullet, second].join("\n"),
    retiredClaims: [{phrase:"AssetGuard+",replacement:null},{phrase:"Available immediately",replacement:null}]});
  assert.equal(gate.sections.experience,[header,bullet,"• Cut errors by 40%."].join("\n"));
  assert.deepEqual(gate.sections.projects[0],[bullet,"• Cut errors by 40%."]);
  assert.ok(gate.blocked.includes("AssetGuard+"));
});

test("early availability cleanup does not leave hybrid-role or causal fragments", async () => {
  const {generatedText} = await import("../src/lib/generatedText.ts");
  assert.equal(generatedText("I am based in London. Available immediately for hybrid roles in London.", ""), "I am based in London.");
  assert.equal(generatedText("I can start as I am available immediately.", ""), "I can start.");
});

test("keep the numbered achievement when a separate availability clause is unsupported", () => {
  const bullet = "• Delivered 12 services; can start within 2 weeks.";
  const result = honestyGate({sections:doc({experience:bullet,projects:{0:[bullet]}}),masterCv:"Delivered 12 services."});
  assert.equal(result.sections.experience, "• Delivered 12 services.");
  assert.deepEqual(result.sections.projects[0], ["• Delivered 12 services."]);
});
