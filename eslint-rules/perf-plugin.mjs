// Local ESLint plugin for the Studio performance guards (task P0-09).
//
//   perf/ratchet                      per-file ceilings for raw frame loops,
//                                     scroll listeners and layout reads
//   perf/no-layout-read-in-hot-path   layout reads inside rAF / scroll / wheel /
//                                     pointermove / mousemove / touchmove callbacks
//
// Both rules read their ceilings from one baseline JSON
// (`eslint-rules/perf-ratchet-baseline.json`), shaped
// `{ "<repo-relative path>": { raf, scrollListener, layoutRead, hotLayoutRead } }`.
// A file that is not listed has ceiling 0, and so has a category that is
// missing from its entry. Without a `baseline` option every ceiling is 0.
//
// With `{ collect: true }` a rule reports every occurrence as `perf-collect:<category>`
// and ignores the baseline; `eslint-rules/collect-baseline.mjs` uses that mode to
// write the baseline. Never hand-edit the baseline: regenerate it with
// `node eslint-rules/collect-baseline.mjs`.
//
// Plain Node ESM, no dependencies beyond ESLint itself.

// Paths: baseline keys are relative to ESLint's working directory (`context.cwd`),
// which is the repository root for `npm run lint` and for collect-baseline.mjs.
// (No `import.meta` here, so the Playwright unit runner can load this file.)

import fs from "node:fs";
import path from "node:path";

export const RATCHET_CATEGORIES = ["raf", "scrollListener", "layoutRead"];
export const HOT_CATEGORY = "hotLayoutRead";
export const BASELINE_CATEGORIES = [...RATCHET_CATEGORIES, HOT_CATEGORY];

/** Member properties (and the two bare calls below) that force or read layout. */
export const LAYOUT_READ_PROPERTIES = new Set([
  "getBoundingClientRect",
  "getClientRects",
  "offsetWidth",
  "offsetHeight",
  "offsetTop",
  "offsetLeft",
  "clientWidth",
  "clientHeight",
  "scrollWidth",
  "scrollHeight",
  "getComputedStyle",
  "elementFromPoint",
  "elementsFromPoint",
  "innerText",
]);

/** `getComputedStyle(el)` written without `window.`: a CallExpression on an Identifier. */
const BARE_LAYOUT_CALLS = new Set(["getComputedStyle"]);

/** Event types whose listeners run on every input frame. */
export const HOT_EVENTS = new Set(["scroll", "wheel", "pointermove", "mousemove", "touchmove"]);

const PLAN_NOTE =
  "Phase 2 moves loops and listeners into app/components/studio/core; see PERFORMANCE_MASTER_PLAN.md R4/G7.";

const OPTIONS_SCHEMA = [
  {
    type: "object",
    properties: {
      baseline: { type: "string" },
      collect: { type: "boolean" },
    },
    additionalProperties: false,
  },
];

// ---------------------------------------------------------------------------
// Baseline (read once per process and path)

const baselineCache = new Map();

/** Parsed baseline for `file` (absolute, or relative to `cwd`). */
export function loadBaseline(file, cwd) {
  const abs = path.isAbsolute(file) ? file : path.join(cwd, file);
  if (!baselineCache.has(abs)) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(abs, "utf8"));
    } catch (error) {
      throw new Error(`perf plugin: cannot read baseline ${abs}: ${error.message}`);
    }
    baselineCache.set(abs, parsed && typeof parsed === "object" ? parsed : {});
  }
  return baselineCache.get(abs);
}

/** Path relative to `cwd` with forward slashes (Windows backslashes normalized). */
export function repoKey(filename, cwd) {
  return path.relative(cwd, filename).split(path.sep).join("/");
}

function ceilingFor(context, options, category) {
  if (!options.baseline) return 0;
  const entry = loadBaseline(options.baseline, context.cwd)[repoKey(context.filename, context.cwd)];
  const value = entry && entry[category];
  return Number.isInteger(value) && value > 0 ? value : 0;
}

// ---------------------------------------------------------------------------
// AST helpers

function propertyName(member) {
  if (member.type !== "MemberExpression") return null;
  if (!member.computed && member.property.type === "Identifier") return member.property.name;
  if (member.computed && member.property.type === "Literal" && typeof member.property.value === "string") {
    return member.property.value;
  }
  return null;
}

function calleeName(call) {
  const callee = call.callee;
  if (callee.type === "Identifier") return callee.name;
  return propertyName(callee);
}

/** `requestAnimationFrame(...)` or `<anything>.requestAnimationFrame(...)`. */
export function isRafCall(node) {
  return node.type === "CallExpression" && calleeName(node) === "requestAnimationFrame";
}

/** The literal event type of `<target>.addEventListener("<type>", ...)`, or null. */
function listenerEventType(node) {
  if (node.type !== "CallExpression") return null;
  if (propertyName(node.callee) !== "addEventListener") return null;
  const first = node.arguments[0];
  if (first && first.type === "Literal" && typeof first.value === "string") return first.value;
  if (first && first.type === "TemplateLiteral" && first.expressions.length === 0) {
    return first.quasis[0].value.cooked;
  }
  return null;
}

/** The property name if `node` is a layout read, else null. */
function layoutReadName(node) {
  if (node.type === "MemberExpression") {
    const name = propertyName(node);
    return name && LAYOUT_READ_PROPERTIES.has(name) ? name : null;
  }
  if (node.type === "CallExpression" && node.callee.type === "Identifier" && BARE_LAYOUT_CALLS.has(node.callee.name)) {
    return node.callee.name;
  }
  return null;
}

const FUNCTION_TYPES = new Set(["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration"]);

/** Strips TypeScript wrappers (`as`, `satisfies`, `!`, `<T>x`). */
function unwrap(expr) {
  let e = expr;
  while (e && (e.type === "TSAsExpression" || e.type === "TSSatisfiesExpression" || e.type === "TSNonNullExpression" || e.type === "TSTypeAssertion")) {
    e = e.expression;
  }
  return e;
}

/** Function node a name refers to, if it is declared in this file as a function. */
function resolveFunction(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (!variable) continue;
    for (const def of variable.defs) {
      if (def.type === "FunctionName" && FUNCTION_TYPES.has(def.node.type)) return def.node;
      if (def.type === "Variable" && def.node.init) {
        const init = unwrap(def.node.init);
        if (init && FUNCTION_TYPES.has(init.type)) return init;
      }
    }
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// perf/ratchet

const ratchet = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Per-file ceilings for requestAnimationFrame calls, scroll listeners and layout reads in Studio code (P0-09).",
    },
    schema: OPTIONS_SCHEMA,
    messages: {
      exceeds:
        "perf/ratchet: {{category}} count {{count}} exceeds this file's ceiling {{ceiling}} (eslint-rules/perf-ratchet-baseline.json). " +
        PLAN_NOTE,
      collect: "perf-collect:{{category}}",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const found = { raf: [], scrollListener: [], layoutRead: [] };
    return {
      CallExpression(node) {
        if (isRafCall(node)) found.raf.push(node);
        if (listenerEventType(node) === "scroll") found.scrollListener.push(node);
        if (node.callee.type === "Identifier" && layoutReadName(node)) found.layoutRead.push(node);
      },
      MemberExpression(node) {
        if (layoutReadName(node)) found.layoutRead.push(node);
      },
      "Program:exit"() {
        for (const category of RATCHET_CATEGORIES) {
          const nodes = found[category];
          if (options.collect) {
            for (const node of nodes) context.report({ node, messageId: "collect", data: { category } });
            continue;
          }
          const ceiling = ceilingFor(context, options, category);
          if (nodes.length <= ceiling) continue;
          // Which occurrence is "new" is unknowable; flag every one past the ceiling.
          for (const node of nodes.slice(ceiling)) {
            context.report({
              node,
              messageId: "exceeds",
              data: { category, count: String(nodes.length), ceiling: String(ceiling) },
            });
          }
        }
      },
    };
  },
};

// ---------------------------------------------------------------------------
// perf/no-layout-read-in-hot-path

const noLayoutReadInHotPath = {
  meta: {
    type: "problem",
    docs: {
      description:
        "No layout reads inside requestAnimationFrame callbacks or scroll/wheel/pointermove/mousemove/touchmove listeners (AGENTS.md performance invariants).",
    },
    schema: OPTIONS_SCHEMA,
    messages: {
      hot:
        'perf/no-layout-read-in-hot-path: layout read "{{name}}" inside a {{kind}} callback; this file has {{count}} such reads, ceiling {{ceiling}} (eslint-rules/perf-ratchet-baseline.json). ' +
        "Cache geometry in a ResizeObserver, resize or IntersectionObserver callback and read only cached values here. " +
        PLAN_NOTE,
      collect: "perf-collect:{{category}}",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const sourceCode = context.sourceCode;
    /** function node -> { kind } of the hot position that names it */
    const hotFunctions = new Map();
    const pendingNames = [];
    const reads = [];

    function markHot(arg, kind) {
      const target = unwrap(arg);
      if (!target) return;
      const info = { kind };
      if (FUNCTION_TYPES.has(target.type)) {
        if (!hotFunctions.has(target)) hotFunctions.set(target, info);
      } else if (target.type === "Identifier") {
        pendingNames.push({ identifier: target, info });
      }
    }

    return {
      CallExpression(node) {
        if (isRafCall(node) && node.arguments[0]) {
          markHot(node.arguments[0], "requestAnimationFrame");
        }
        const type = listenerEventType(node);
        if (type && HOT_EVENTS.has(type) && node.arguments[1]) {
          markHot(node.arguments[1], `"${type}" listener`);
        }
        if (node.callee.type === "Identifier" && layoutReadName(node)) reads.push(node);
      },
      MemberExpression(node) {
        if (layoutReadName(node)) reads.push(node);
      },
      "Program:exit"() {
        // One level deep: a named function declared in this file.
        for (const { identifier, info } of pendingNames) {
          const fn = resolveFunction(sourceCode, identifier);
          if (fn && !hotFunctions.has(fn)) hotFunctions.set(fn, info);
        }
        const violations = [];
        for (const node of reads) {
          for (let parent = node.parent; parent; parent = parent.parent) {
            const info = hotFunctions.get(parent);
            if (info) {
              violations.push({ node, info });
              break;
            }
          }
        }
        if (options.collect) {
          for (const { node } of violations) {
            context.report({ node, messageId: "collect", data: { category: HOT_CATEGORY } });
          }
          return;
        }
        const ceiling = ceilingFor(context, options, HOT_CATEGORY);
        if (violations.length <= ceiling) return;
        for (const { node, info } of violations.slice(ceiling)) {
          context.report({
            node,
            messageId: "hot",
            data: {
              name: layoutReadName(node),
              kind: info.kind,
              count: String(violations.length),
              ceiling: String(ceiling),
            },
          });
        }
      },
    };
  },
};

const perfPlugin = {
  meta: { name: "perf" },
  rules: {
    ratchet,
    "no-layout-read-in-hot-path": noLayoutReadInHotPath,
  },
};

export default perfPlugin;
