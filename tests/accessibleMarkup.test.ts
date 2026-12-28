// JH-129: rules that every page keeps for a keyboard and a screen reader. They are read from the source of all
// pages and components, so a new screen that breaks one fails here with its file and line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { rulesOf, stylesheets } from "./support/css.ts";
import { buttonNews } from "../src/components/ButtonStatus.tsx";

const root = fileURLToPath(new URL("../", import.meta.url));
// opengraph-image draws the picture of a shared link, not a page.
const list = (folder: string, end = /\.tsx$/) => (readdirSync(join(root, folder), { recursive: true }) as string[])
  .map((name) => join(root, folder, name)).filter((path) => end.test(path) && !/opengraph-image/.test(path) && !path.includes(join("src", "app", "api"))).sort();

const trees = new Map<string, ts.SourceFile>();
function tree(path: string): ts.SourceFile {
  let made = trees.get(path);
  if (!made) trees.set(path, made = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return made;
}
type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
const at = (node: ts.Node) => `${relative(root, node.getSourceFile().fileName)}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
const nameOf = (tag: Tag) => tag.tagName.getText();
const elementOf = (tag: Tag): ts.Node => (ts.isJsxOpeningElement(tag) ? tag.parent : tag);
function tags(start: ts.Node): Tag[] {
  const found: Tag[] = [];
  const visit = (node: ts.Node) => { if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) found.push(node); node.forEachChild(visit); };
  visit(start);
  return found;
}
/** The value of an attribute as it is written: "x", {x} without its braces, or "" when it stands alone. */
function attr(tag: Tag, name: string): string | undefined {
  const found = tag.attributes.properties.find((one): one is ts.JsxAttribute => ts.isJsxAttribute(one) && one.name.getText() === name);
  if (!found) return undefined;
  const value = found.initializer;
  if (!value) return "";
  if (ts.isStringLiteral(value)) return value.text;
  const inside = ts.isJsxExpression(value) ? value.expression : value;
  return inside && ts.isStringLiteralLike(inside) ? inside.text : inside?.getText() ?? "";
}
/** The nearest element around it that passes the test. */
function around(tag: Tag, passes: (parent: Tag) => boolean): ts.JsxElement | undefined {
  for (let node: ts.Node | undefined = elementOf(tag).parent; node; node = node.parent) if (ts.isJsxElement(node) && passes(node.openingElement)) return node;
  return undefined;
}
const hidden = (tag: Tag) => attr(tag, "aria-hidden") === "true" || attr(tag, "aria-hidden") === "";
const parts = [...list("src/app"), ...list("src/components")];
const all = parts.flatMap((path) => tags(tree(path)));

// ── Has it words? ────────────────────────────────────────────────────────────

const PICTURES = new Set(["svg", "Icon", "LogoMark", "img", "Image"]);
/** True when a screen reader gets words from it, whatever the state is. Text from a variable counts as words. */
function speaks(node: ts.Node): boolean {
  if (ts.isJsxText(node) || ts.isStringLiteralLike(node)) return /[\p{L}\p{N}]/u.test(node.text);
  if (ts.isJsxExpression(node)) return !!node.expression && speaks(node.expression);
  if (ts.isParenthesizedExpression(node)) return speaks(node.expression);
  if (ts.isConditionalExpression(node)) return speaks(node.whenTrue) && speaks(node.whenFalse);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return false;
  if (ts.isJsxFragment(node)) return node.children.some(speaks);
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    if (hidden(tag)) return false;
    if (attr(tag, "aria-label") || attr(tag, "alt")) return true;
    if (PICTURES.has(nameOf(tag))) return false;
    return ts.isJsxElement(node) ? node.children.some(speaks) : /^[A-Z]/.test(nameOf(tag));
  }
  return !(ts.isToken(node) && node.kind !== ts.SyntaxKind.Identifier);
}
const named = (tag: Tag) => !!(attr(tag, "aria-label") || attr(tag, "aria-labelledby"));

test("every picture says what it shows, or that it shows nothing", () => {
  assert.deepEqual(all.filter((tag) => /^(?:img|Image)$/.test(nameOf(tag)) && attr(tag, "alt") === undefined).map(at), []);
});

test("a button or a link that holds only a picture or a sign has a name", () => {
  const silent = all.filter((tag) => /^(?:button|a|summary|Link|Button)$/.test(nameOf(tag)) && !named(tag) && !hidden(tag)
    && !(ts.isJsxOpeningElement(tag) && tag.parent.children.some(speaks))
    // The shared Button passes on what it is given.
    && !tag.getSourceFile().fileName.endsWith("ui/Button.tsx"));
  assert.deepEqual(silent.map(at), []);
});

test("every field has a label", () => {
  const bare = all.filter((tag) => {
    if (!/^(?:input|select|textarea|Input|Textarea)$/.test(nameOf(tag)) || named(tag) || hidden(tag) || attr(tag, "type") === "hidden") return false;
    if (/ui\/(?:Input|Textarea)\.tsx$/.test(tag.getSourceFile().fileName)) return false; // The shared ones: their label is where they are used.
    const label = around(tag, (parent) => nameOf(parent) === "label");
    if (label && label.children.some((child) => child !== elementOf(tag) && speaks(child))) return false;
    const id = attr(tag, "id");
    return !(id && tags(tag.getSourceFile()).some((other) => attr(other, "htmlFor") === id));
  });
  assert.deepEqual(bare.map(at), []);
});

test("what can be clicked can be reached and pressed with a keyboard", () => {
  const PRESSABLE = /^(?:a|button|input|select|textarea|summary|label|option|form|details|dialog)$/;
  const mouseOnly = all.filter((tag) => /^[a-z]/.test(nameOf(tag)) && !PRESSABLE.test(nameOf(tag)) && attr(tag, "onClick") !== undefined
    // Tailor's preview: this hears the clicks of two real buttons inside it (CvPreview, data-applied and data-new-job).
    && attr(tag, "onClick") !== "onPreviewClick"
    // A dark area behind a menu or a dialog: it is hidden from a screen reader, and Escape does the same.
    && !hidden(tag) && !(attr(tag, "role") && attr(tag, "onKeyDown") !== undefined));
  assert.deepEqual(mouseOnly.map(at), []);
});

// ── What a page draws at the same time ───────────────────────────────────────

/** What has to be true: one fact, all of these, or one of these. */
type Rule = string | { all: Rule[] } | { any: Rule[] };
/** A condition from the source, taken apart as far as its text tells. `yes` is what it has to come out as. */
function rule(condition: ts.Expression, yes: boolean, place: string): Rule {
  if (ts.isParenthesizedExpression(condition)) return rule(condition.expression, yes, place);
  if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) return rule(condition.operand, !yes, place);
  if (ts.isBinaryExpression(condition)) {
    const { left, right, operatorToken: { kind } } = condition;
    const and = kind === ts.SyntaxKind.AmpersandAmpersandToken;
    if (and || kind === ts.SyntaxKind.BarBarToken) {
      const both = [rule(left, yes, place), rule(right, yes, place)];
      return and === yes ? { all: both } : { any: both };
    }
    if (kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) return `${yes ? "not " : ""}${left.getText()} === ${right.getText()} in ${place}`;
  }
  return `${yes ? "" : "not "}${condition.getText().replace(/\s+/g, " ")} in ${place}`;
}
function clash(one: string, other: string): boolean {
  if (one === "not " + other || other === "not " + one) return true;
  // screen === "job" and screen === "ready"
  const [x, y] = [one, other].map((fact) => fact.match(/^(?!not )(.+) === (\S+) in (.+)$/));
  return !!x && !!y && x[1] === y[1] && x[3] === y[3] && x[2] !== y[2];
}
/** Can all of it be true at once? */
function possible([first, ...rest]: Rule[], known: string[] = []): boolean {
  if (first === undefined) return true;
  if (typeof first === "string") return !known.some((fact) => clash(fact, first)) && possible(rest, [...known, first]);
  return "all" in first ? possible([...first.all, ...rest], known) : first.any.some((one) => possible([one, ...rest], known));
}

type Seen = { tag: Tag; when: Rule[] };
const SRC = join(root, "src");
function fileOf(from: string, id: string): string | undefined {
  const base = id.startsWith("@/") ? join(SRC, id.slice(2)) : id.startsWith(".") ? join(dirname(from), id) : undefined;
  return base && [base, base + ".tsx"].find((path) => path.endsWith(".tsx") && existsSync(path));
}
/** The function that draws a component: the default export, or one by its name. */
function component(path: string, name: string): ts.Node | undefined {
  let found: ts.Node | undefined;
  const has = (node: ts.Node, kind: ts.SyntaxKind) => ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((one) => one.kind === kind);
  tree(path).forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && (name === "default" ? has(node, ts.SyntaxKind.DefaultKeyword) : node.name?.text === name)) found = node;
    if (ts.isExportAssignment(node) && name === "default" && ts.isIdentifier(node.expression)) found = component(path, node.expression.text);
    if (ts.isVariableStatement(node)) for (const one of node.declarationList.declarations) if (one.name.getText() === name) found = one.initializer;
  });
  return found;
}
/** Every element that a component can draw, its own components included, each with what has to be true for it. */
function drawn(path: string, name: string, given: Rule[] = [], depth = 0): Seen[] {
  const start = component(path, name);
  if (!start || depth > 8) return [];
  const out: Seen[] = [], place = relative(root, path);
  const leaves = (node: ts.Statement): boolean => ts.isReturnStatement(node) || ts.isThrowStatement(node) || (ts.isBlock(node) && node.statements.some(leaves));
  const visit = (node: ts.Node, when: Rule[]): void => {
    if (ts.isBlock(node)) {
      let now = when;
      for (const line of node.statements) {
        visit(line, now);
        if (ts.isIfStatement(line) && !line.elseStatement && leaves(line.thenStatement)) now = [...now, rule(line.expression, false, place)];
      }
      return;
    }
    if (ts.isIfStatement(node)) {
      visit(node.thenStatement, [...when, rule(node.expression, true, place)]);
      if (node.elseStatement) visit(node.elseStatement, [...when, rule(node.expression, false, place)]);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      visit(node.whenTrue, [...when, rule(node.condition, true, place)]);
      visit(node.whenFalse, [...when, rule(node.condition, false, place)]);
      return;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return visit(node.right, [...when, rule(node.left, true, place)]);
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement : node, own = nameOf(tag);
      // hidden={screen !== "job"}: it is in the page, but not shown.
      const shut = tag.attributes.properties.find((one): one is ts.JsxAttribute => ts.isJsxAttribute(one) && one.name.getText() === "hidden")?.initializer;
      const here = shut && ts.isJsxExpression(shut) && shut.expression ? [...when, rule(shut.expression, false, place)] : when;
      out.push({ tag, when: here });
      if (/^[A-Z]\w*$/.test(own)) {
        const from = tree(path).statements.filter(ts.isImportDeclaration).find((line) => line.importClause?.name?.text === own
          || (line.importClause?.namedBindings && ts.isNamedImports(line.importClause.namedBindings) && line.importClause.namedBindings.elements.some((one) => one.name.text === own)));
        const file = from ? fileOf(path, (from.moduleSpecifier as ts.StringLiteral).text) : path;
        if (file) out.push(...drawn(file, from?.importClause?.name?.text === own ? "default" : own, here, depth + 1));
      }
      node.forEachChild((child) => visit(child, here));
      return;
    }
    node.forEachChild((child) => visit(child, when));
  };
  visit(start, given);
  return out;
}
const pages = parts.filter((path) => /(?:^|[\\/])(?:page|not-found|error)\.tsx$/.test(path));
/** Two of the same that can be on one screen together. */
const together = (seen: Seen[]) => seen.flatMap((one, i) => seen.slice(i + 1).filter((other) => possible([...one.when, ...other.when])).map((other) => `${at(one.tag)} and ${at(other.tag)}`));

test("the reader of the pages knows what can be on one screen, and what cannot", () => {
  const cases: [string, string, boolean][] = [
    ["a", "!a", false], ["a && b", "!b", false], ["!(a || b)", "b", false], ["a && !b", "!(a && !b)", false], ["a || b", "!(a || b)", false],
    ['step === "one"', 'step === "two"', false], ['step !== "one"', 'step === "one"', false],
    ["a", "b", true], ["a || b", "!a", true], ['step !== "one"', 'step === "two"', true],
  ];
  const read = (text: string) => rule((ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true).statements[0] as ts.ExpressionStatement).expression, true, "x");
  for (const [one, other, can] of cases) assert.equal(possible([read(one), read(other)]), can, `${one} beside ${other}`);
});

test("a page has one main heading at a time", () => {
  assert.ok(pages.length > 20);
  const none = pages.filter((path) => {
    const headings = drawn(path, "default").filter(({ tag }) => nameOf(tag) === "h1");
    assert.deepEqual(together(headings), [], relative(root, path));
    // src/app/dev is a 404 for everybody but a developer.
    return !headings.length && !path.includes(join("app", "dev"));
  });
  assert.deepEqual(none.map((path) => relative(root, path)), []);
});

test("every page has one <main id=\"content\">, and the menu is not inside it", () => {
  for (const path of pages) {
    const seen = drawn(path, "default"), mains = seen.filter(({ tag }) => nameOf(tag) === "main");
    assert.ok(mains.length, `${relative(root, path)} has no main`);
    assert.deepEqual(mains.filter(({ tag }) => attr(tag, "id") !== "content").map(({ tag }) => at(tag)), []);
    assert.deepEqual(together(mains), [], relative(root, path));
    // "Skip to the content" would skip nothing.
    assert.deepEqual(seen.filter(({ tag }) => nameOf(tag) === "AppHeader" && around(tag, (parent) => nameOf(parent) === "main")).map(({ tag }) => at(tag)), []);
  }
});

test("the first stop of the Tab key is \"Skip to the content\", on every page, and it shows only on focus", () => {
  const layout = tree(join(SRC, "app", "layout.tsx")), body = tags(layout).find((tag) => nameOf(tag) === "body")!;
  const inside = tags(body.parent).filter((tag) => tag !== body);
  assert.equal(nameOf(inside[0]!), "SkipLink");
  assert.ok(body.parent.getText().indexOf("<SkipLink") < body.parent.getText().indexOf("{children}"));
  const [link] = tags(tree(join(SRC, "components", "ui", "SkipLink.tsx")));
  assert.deepEqual([nameOf(link!), attr(link!, "href"), attr(link!, "className")], ["a", "#content", "skipLink"]);
  const rules = rulesOf("globals.css").filter((rule) => rule.selectors.some((one) => one.startsWith(".skipLink")));
  const away = rules.find((rule) => rule.selectors.includes(".skipLink:not(:focus)"));
  assert.match(away?.set.transform ?? "", /translateY\(-/);
  for (const rule of rules) assert.ok(!/none|hidden/.test(`${rule.set.display} ${rule.set.visibility}`), "a hidden link cannot be reached");
});

// ── Said aloud ───────────────────────────────────────────────────────────────

// role="status", role={held ? "alert" : "status"}, aria-live, or the shared StatusText, which has a role by itself.
const live = (tag: Tag) => /(?:^|")(?:status|alert)(?:$|")/.test(attr(tag, "role") ?? "") || attr(tag, "aria-live") !== undefined || nameOf(tag) === "StatusText";
/** The texts on the screen, each with the element that holds it. */
function texts(path: string): { node: ts.Node; text: string; holder: Tag }[] {
  const out: { node: ts.Node; text: string; holder: Tag }[] = [];
  const visit = (node: ts.Node, holder?: Tag): void => {
    // Words in an attribute, or handed to a function, are not on the screen here.
    if (ts.isJsxAttribute(node) || (ts.isCallExpression(node) && ts.isIdentifier(node.expression))) { node.forEachChild((child) => visit(child)); return; }
    if (ts.isJsxElement(node)) holder = node.openingElement;
    if (holder && (ts.isJsxText(node) || ts.isStringLiteralLike(node)) && node.text.trim()) out.push({ node, text: node.text.trim(), holder });
    node.forEachChild((child) => visit(child, holder));
  };
  visit(tree(path));
  return out;
}
const said = (tag: Tag) => live(tag) || !!around(tag, live);
const inButton = (tag: Tag) => /^(?:button|Button)$/.test(nameOf(tag)) || !!around(tag, (parent) => /^(?:button|Button)$/.test(nameOf(parent)));

test("a text that says the page is working is said aloud", () => {
  // TryJobs: /try says "Finding your jobs" itself. CvUpload and SentCvBlock: a line of their own beside the drawing.
  const elsewhere = new Set(["src/app/try/TryJobs.tsx", "src/app/CvUpload.tsx", "src/app/applications/SentCvBlock.tsx"]);
  const silent = parts.filter((path) => !elsewhere.has(relative(root, path).replaceAll("\\", "/"))).flatMap((path) => texts(path)
    .filter(({ text, holder }) => /^[A-Z][a-z]+ing\b.*(?:…|\.\.\.)$/.test(text) && !said(holder) && !inButton(holder) && nameOf(holder) !== "option"));
  assert.deepEqual(silent.map(({ node, text }) => `${at(node)} ${text}`), []);
  for (const file of elsewhere) assert.match(readFileSync(join(root, file === "src/app/try/TryJobs.tsx" ? "src/app/try/page.tsx" : file), "utf8"), /className="srOnly" role="status"/, file);
});

test("a button that says it is working, or that it has copied, is said aloud too", () => {
  assert.ok(tags(tree(join(SRC, "app", "layout.tsx"))).some((tag) => nameOf(tag) === "ButtonStatus"));
  const [line] = tags(tree(join(SRC, "components", "ButtonStatus.tsx")));
  assert.equal(attr(line!, "role"), "status");
  for (const label of ["Saving…", "Preparing CVs…", " Copied ✓", "Copied", "Saved to Applications ✓", "Finding your jobs...", "Couldn't copy"]) assert.equal(buttonNews(label), label.trim());
  for (const label of ["Save", "Copy", "Show more", "Hide", "3", "", null, undefined]) assert.equal(buttonNews(label), "");
  // The words that buttons change to are the ones it knows.
  const words = parts.flatMap((path) => texts(path).filter(({ text, holder }) => inButton(holder) && /^(?:[A-Z][a-z]+ing\b.*(?:…|\.\.\.)|Copied.*)$/.test(text)));
  assert.ok(words.length > 50, `${words.length} found`);
  assert.deepEqual(words.filter(({ text }) => !buttonNews(text)).map(({ node, text }) => `${at(node)} ${text}`), []);
});

test("an error is an alert", () => {
  const quiet: string[] = [];
  for (const path of parts) {
    const visit = (node: ts.Node) => {
      if (ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent) && /(?:^|[a-z.])[eE]rror$/.test(node.expression.getText()) && !said(node.parent.openingElement)) quiet.push(at(node));
      node.forEachChild(visit);
    };
    visit(tree(path));
  }
  assert.deepEqual(quiet, []);
});

// ── The mark of the keyboard ─────────────────────────────────────────────────

test("where the outline is taken away, the keyboard's place is marked in another way that can be seen", () => {
  const rules = stylesheets().flatMap(rulesOf);
  // Places the page puts the reader at, not controls: the main part, and a dialog as it opens.
  const PLACES = new Set(["#content:focus", ".gamePopup__panel:focus"]);
  // Colours that tests/paperContrast.test.ts measures. A tint such as --amber-dim is not a mark: it is 1.2:1.
  const MARK = /var\(--(?:focus-ring|amber|text|jh-ink|jh-stamp-text|jh-focus)\)/;
  const marks = (set: Record<string, string>) => [set.outline, set["outline-color"], set["box-shadow"], set.stroke].some((value) => MARK.test(value ?? ""));
  const base = (selector: string) => selector.replace(/:(?:focus-visible|focus-within|focus|hover|active|not\([^)]*\))/g, "");
  // ".pipeNode:focus-visible rect" marks .pipeNode.
  const owner = (selector: string) => base(selector.slice(0, selector.indexOf(":focus")));
  const marked = new Set(rules.filter((rule) => marks(rule.set)).flatMap((rule) => rule.selectors.filter((one) => one.includes(":focus")).map(owner)));
  const bare = rules.filter((rule) => /^(?:none|0)$/.test(rule.set.outline ?? "")).flatMap((rule) => rule.selectors
    .filter((one) => !PLACES.has(one) && !(/:focus/.test(one) && marks(rule.set)) && !marked.has(base(one)))
    .map((one) => `${rule.where} ${one}`));
  assert.deepEqual(bare, []);
  // And a mark that is written must be one that can be seen. "outline: var(--focus-ring)" is not even an outline.
  const faint = rules.filter((rule) => rule.selectors.some((one) => /:focus-visible/.test(one)) && (rule.set.outline ?? rule.set["box-shadow"]) !== undefined && !marks(rule.set)
    && !/var\(--jh-stamp\)/.test(rule.set.outline ?? ""));
  assert.deepEqual(faint.map((rule) => `${rule.where} ${rule.selectors[0]}`), []);
  assert.deepEqual(rules.filter((rule) => /focus-ring/.test(rule.set.outline ?? "")).map((rule) => rule.where), []);
});

// ── Less motion ──────────────────────────────────────────────────────────────

test("who asks for less motion gets no animation, no waiting for one and no smooth scroll", () => {
  const stop = rulesOf("globals.css").find((rule) => rule.media === "@media (prefers-reduced-motion: reduce)" && rule.selectors.join() === "*,*::before,*::after");
  assert.deepEqual(stop?.set, { "animation-duration": "0.01ms", "animation-delay": "0s", "animation-iteration-count": "1", "transition-duration": "0.01ms", "transition-delay": "0s", "scroll-behavior": "auto" });
  // A scroll or a change of screen that a script starts does not listen to the stylesheet: its function has to ask.
  const asks = (node: ts.Node | undefined) => !!node && /prefers-reduced-motion/.test(node.getText());
  const moves: ts.Node[] = [], deaf: string[] = [];
  for (const path of list("src", /\.tsx?$/)) {
    const visit = (node: ts.Node) => {
      const smooth = ts.isPropertyAssignment(node) && node.name.getText() === "behavior" && !/^"(?:instant|auto)"$/.test(node.initializer.getText());
      if (smooth || (ts.isIdentifier(node) && node.text === "startViewTransition")) {
        moves.push(node);
        const outer = (from: ts.Node): ts.Node => (ts.isFunctionLike(from) || ts.isSourceFile(from) ? from : outer(from.parent));
        let near = outer(node);
        // behavior: scrollMode()
        const called = smooth && ts.isCallExpression(node.initializer) ? component(path, node.initializer.expression.getText()) : undefined;
        // A callback, as in setTimeout(() => ...), belongs to the function around it. An effect is on its own.
        while (!asks(near) && near.parent && ts.isCallExpression(near.parent) && !/^use/.test(near.parent.expression.getText())) near = outer(near.parent);
        if (!asks(near) && !asks(called)) deaf.push(at(node));
      }
      node.forEachChild(visit);
    };
    visit(tree(path));
  }
  assert.ok(moves.length > 5, `${moves.length} found`);
  assert.deepEqual(deaf, []);
});
