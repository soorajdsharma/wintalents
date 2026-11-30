import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Check, Search, Github, Globe, Linkedin, Mail, Code2, Sparkles, Twitter, Layers, Pencil, RotateCcw, ExternalLink, History, Trash2, Clock } from "lucide-react";
import sourceProLogo from "@/assets/suraj-profile.jpeg.asset.json";
import themeToggle from "@/assets/theme-toggle-sun.png.asset.json";
import platformSupport from "@/assets/platform-support.png.asset.json";
import { copyText } from "@/lib/clipboard";
import { convertBooleanMode, type BooleanMode } from "@/lib/boolean-mode";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";



export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LinkedIn X-Ray Search & Boolean Generator | Win Talents" },
      {
        name: "description",
        content:
          "Win Talents builds LinkedIn X-Ray Search strings and Boolean queries for Google and GitHub in seconds. Free sourcing tool for recruiters.",
      },
      { property: "og:title", content: "LinkedIn X-Ray Search & Boolean Generator | Win Talents" },
      {
        property: "og:description",
        content:
          "Generate LinkedIn X-Ray Search, Google X-Ray and GitHub Boolean queries instantly. Source better talent, faster.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://wintalent.lovable.app/" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://wintalent.lovable.app/" }],
  }),

  component: SourcePro,
});

const DEFAULT_QUERY = "";
const HISTORY_KEY = "source-pro-boolean-history";
const MAX_HISTORY = 5;
const GOOGLE_XRAY_OPERATORS = [
  "site:linkedin.com/in",
  "inurl:linkedin.com/in",
  "*.linkedin.com/in/*",
  "site:scribd.com/document",
  "site:leetcode.com/u/",
  "site:codebasics.io/portfolio/",
  "site:stackoverflow.com/users",
  "site:npmjs.com/~",
  "site:pypi.org/user/",
  "site:kaggle.com",
  "site:hackerrank.com",
  "site:codechef.com",
  "site:dev.to",
];


function normalizeBoolean(input: string): string {
  // Collapse whitespace/newlines into single spaces while preserving quoted strings
  return input.replace(/\s+/g, " ").trim();
}

function toLinkedInBoolean(input: string): string {
  // LinkedIn supports AND OR NOT (), quotes. Just normalize.
  return normalizeBoolean(input);
}

function wrapIfNeeded(q: string): string {
  if (!q) return "";
  // If already wrapped in an outer paren pair, don't double-wrap.
  if (q.startsWith("(") && q.endsWith(")")) return q;
  return `(${q})`;
}

function toGoogleStyle(q: string, pipeOr = false): string {
  // Google X-Ray transform — token-based, case-sensitive:
  //   AND (uppercase)  -> ignored  (whitespace = implicit AND)
  //   NOT (uppercase)  -> "-" prefix on the next token/group  (exclusion)
  //   OR  (uppercase)  -> kept as explicit OR node (rendered as "|" when pipeOr=true)
  //   "or" (lowercase) -> treated as a plain keyword
  //   quoted phrases   -> preserved verbatim
  //   parentheses      -> preserved when they contain an OR, otherwise stripped
  //   search operators (site:, filetype:, intitle:, etc.) -> preserved as keywords

  // 1. Tokenize while preserving quoted phrases and parens as their own tokens.
  const tokens: string[] = [];
  const re = /"[^"]*"|\(|\)|\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q)) !== null) tokens.push(m[0]);

  // 2. Transform token stream per the rules above.
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "AND") continue;                    // ignore
    if (t === "NOT") {                            // exclusion prefix on next token
      const next = tokens[i + 1];
      if (next !== undefined) {
        out.push(`-${next}`);
        i++;
      }
      continue;
    }
    // Uppercase OR is the only OR operator. Lowercase "or" falls through as keyword.
    out.push(t);
  }

  // 3. Join, then strip redundant parens (groups without an explicit OR).
  let s = out.join(" ");
  const quotes: string[] = [];
  s = s.replace(/"[^"]*"/g, (mm) => {
    quotes.push(mm);
    return `\u0000${quotes.length - 1}\u0000`;
  });
  let prev: string;
  do {
    prev = s;
    s = s.replace(/\(([^()]*)\)/g, (mm, inner) =>
      /\bOR\b/.test(inner) ? mm : ` ${inner} `,
    );
  } while (s !== prev);
  // Tidy: fix "- foo" -> "-foo" from token join, tighten parens,
  // then render OR as "|" for Google X-Ray or " OR " otherwise, and restore quotes.
  s = s.replace(/-\s+/g, "-");
  s = s.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  s = s.replace(/\s*OR\s*/g, pipeOr ? " | " : " OR ");
  s = s.replace(/\u0000(\d+)\u0000/g, (_, idx) => quotes[Number(idx)]);
  return s.replace(/\s+/g, " ").trim();
}

function toGitHubXRay(input: string): string {
  const q = normalizeBoolean(input);
  if (!q) return "";
  return `site:github.com ${toGoogleStyle(q)}`;
}

function toGoogleXRay(input: string): string {
  const q = normalizeBoolean(input);
  if (!q) return "";
  return toGoogleStyle(q, true);
}


function toNestedSearch(input: string): string {
  // LinkedIn Free Boolean Optimizer.
  // Step 1: Tokenize. Step 2: Count AND/OR/NOT. Step 3: if <=5 return original.
  // Steps 4-9: quote keywords, format OR as ` OR"x"`, keep AND/NOT padded,
  // preserve parentheses and logic.
  if (!input.trim()) return "";

  type Tok =
    | { type: "op"; val: "AND" | "OR" | "NOT" }
    | { type: "paren"; val: "(" | ")" }
    | { type: "phrase"; val: string } // already quoted
    | { type: "kw"; val: string }; // bare keyword, no quotes

  const q = input.replace(/\s+/g, " ").trim();
  const tokens: Tok[] = [];
  let i = 0;
  while (i < q.length) {
    const c = q[i];
    if (c === " ") { i++; continue; }
    if (c === "(" || c === ")") { tokens.push({ type: "paren", val: c }); i++; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < q.length && q[j] !== '"') j++;
      tokens.push({ type: "phrase", val: q.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < q.length && !' ()"'.includes(q[j])) j++;
    const w = q.slice(i, j);
    if (w === "AND" || w === "OR" || w === "NOT") {
      tokens.push({ type: "op", val: w });
    } else {
      tokens.push({ type: "kw", val: w });
    }
    i = j;
  }

  const opCount = tokens.filter((t) => t.type === "op").length;
  if (opCount <= 5) return input.trim();

  // Render with formatting rules.
  let out = "";
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    const prev = tokens[k - 1];

    // Determine the textual value of this token (quote keywords/phrases).
    let val = "";
    if (t.type === "phrase") val = `"${t.val}"`;
    else if (t.type === "kw") val = `"${t.val}"`;
    else val = t.val;

    // Determine separator between prev and current.
    let sep = "";
    if (prev) {
      if (t.type === "paren" && t.val === ")") {
        sep = "";
      } else if (prev.type === "paren" && prev.val === "(") {
        sep = "";
      } else if (prev.type === "op" && prev.val === "OR") {
        // OR has space before, no space after → no separator before next token.
        sep = "";
      } else if (t.type === "op" && t.val === "OR") {
        // space before OR
        sep = " ";
      } else {
        // AND/NOT and general case: single space.
        sep = " ";
      }
    }
    out += sep + val;
  }
  return out;
}


const LOCATION_OPTIONS = ["Surat", "Gujarat", "India"];
const PRODUCT_COMPANY_OPTIONS = ["Surat", "Gujarat", "BLR", "Mumbai", "DevTools"];
const LOCATION_SEARCH_LINKS: Record<string, string[]> = {
  Surat: [
    "https://www.linkedin.com/search/results/people/?origin=FACETED_SEARCH&geoUrn=%5B%2290009629%22%2C%22114495808%22%2C%22115855341%22%5D&currentCompany=%5B%22105920263%22%2C%2210238242%22%2C%2213591725%22%2C%2213638290%22%2C%2210378995%22%2C%2213249114%22%2C%22116164382%22%2C%2278303173%22%2C%2276418138%22%2C%22103248751%22%2C%2271940284%22%2C%2280841680%22%2C%2286853191%22%2C%2273858067%22%2C%2282910603%22%2C%2290465035%22%2C%227791920%22%2C%225175084%22%2C%22112995038%22%2C%2214676910%22%2C%2282142996%22%2C%2228741613%22%2C%2277584404%22%2C%22109169983%22%2C%2271753949%22%2C%22135216569%22%2C%2289706940%22%2C%2295057809%22%2C%2278054562%22%2C%2214536937%22%2C%22101596993%22%2C%222260852%22%2C%2281763622%22%2C%2214398501%22%2C%2282556241%22%2C%2286438706%22%2C%226626044%22%2C%2240663328%22%2C%2213187469%22%2C%2279902754%22%2C%2296632121%22%2C%22108234777%22%2C%221612778%22%2C%2213704273%22%2C%2213199209%22%2C%2275882171%22%2C%22134364103%22%2C%22101066764%22%2C%2271246256%22%2C%2213348899%22%2C%2268146166%22%2C%22101887431%22%2C%22108777908%22%2C%2278301119%22%5D",
  ],
  Gujarat: [
    "https://www.linkedin.com/search/results/people/?origin=FACETED_SEARCH&geoUrn=%5B%22101588871%22%5D&currentCompany=%5B%2290823694%22%2C%223824966%22%2C%2281763622%22%2C%2247647578%22%2C%221005672%22%2C%22102893256%22%2C%221413983%22%2C%2213704273%22%2C%2281838640%22%2C%2211477190%22%2C%22107676138%22%2C%2273858067%22%2C%2269589011%22%2C%22250956%22%2C%2296632121%22%2C%2214559449%22%2C%2213199209%22%2C%2286438706%22%2C%22104095092%22%2C%2210667909%22%2C%2255874%22%2C%222844383%22%2C%2211153452%22%2C%2210360663%22%2C%2231194466%22%2C%2268146166%22%2C%2213672016%22%2C%2213591725%22%2C%2299999950%22%2C%2276418138%22%2C%22116164382%22%2C%22109852113%22%2C%2278303173%22%2C%2210378995%22%2C%2265548841%22%2C%2242841004%22%2C%2293269900%22%2C%22100008585%22%2C%2213737839%22%2C%222436910%22%2C%227791920%22%2C%2214765618%22%2C%2214566429%22%2C%2295057809%22%2C%22567268%22%2C%2282142996%22%2C%2228741613%22%2C%2210043620%22%2C%2214676910%22%2C%22112995038%22%2C%22399351%22%2C%2213581265%22%2C%222260852%22%2C%22104603719%22%2C%226626044%22%2C%22606710%22%2C%2290568019%22%2C%2214470267%22%2C%22108859324%22%2C%227211342%22%2C%22101596993%22%2C%223762840%22%2C%2271246256%22%2C%2214398501%22%2C%2213427392%22%2C%2214702949%22%2C%2213194805%22%2C%227790677%22%2C%22117924327%22%2C%2213348899%22%2C%22105008922%22%2C%226431738%22%2C%2279725050%22%2C%226643262%22%2C%2210505302%22%2C%222339440%22%2C%2280841680%22%2C%22103945413%22%2C%2214508165%22%2C%22105973595%22%2C%22163093%22%2C%22108142805%22%2C%2288019561%22%2C%2213251538%22%2C%22108422%22%2C%225053%22%2C%22105483822%22%2C%2210238242%22%2C%2280947197%22%2C%2270954048%22%2C%221701810%22%2C%2277740996%22%2C%2278607284%22%2C%2271940284%22%2C%2288000136%22%2C%2213466894%22%2C%22143247974%22%2C%2288004760%22%2C%2281491877%22%2C%2282166108%22%2C%2213753752%22%2C%2292492121%22%2C%22106638439%22%2C%2213339628%22%2C%2277584404%22%2C%2273377952%22%2C%221190373%22%2C%22103193113%22%2C%2273497823%22%2C%223667747%22%2C%229381687%22%2C%2278054562%22%2C%2271753949%22%2C%22328453%22%2C%22633558%22%5D",
  ],
};
const COMPETITIVE_PROGRAMMING_OPTIONS = [
  "LeetCode",
  "CodeChef",
  "Codeforces",
  "HackerRank",
  "HackerEarth",
  "GeeksforGeeks",
  "DSA",
  "Data Structures and Algorithms",
  "Competitive Programming",
  "CodeVita",
  "Hackathons",
  "Hackathon",
];
const EDUCATION_OPTIONS = [
  "Computer Engineering",
  "Computer Science",
  "Information Technology",
  "CSE",
  "BCA",
  "MCA",
  "MBA",
  "Artificial Intelligence",
  "Machine Learning",
  "AIDS",
  "Bachelor of Engineering",
  "Bachelor of Technology",
  "BTech",
  "BE",
];
const EXPERIENCE_SYNTAX_OPTIONS = [
  '("1+" | "2+" | "3+" | "4+")',
  "2..4 AROUND(4) (exp | experience | years | yrs) Gujarat",
  '3..8 AROUND(4) (exp | experience | years | yrs | "yr of")',
  '"2..5 * experience"',
];

function appendSyntax(query: string, syntax: string): string {
  if (!syntax) return query;
  return query ? `${query} ${syntax}` : syntax;
}

function buildGroup(values: string[]): string {
  const parts = values.map((v) => (/\s/.test(v) ? `"${v}"` : v));
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `(${parts.join(" OR ")})`;
}

function countOperators(input: string): number {
  if (!input) return 0;
  // Only AND, OR, NOT count as operators. Ignore anything inside quotes.
  const unquoted = input.replace(/"[^"]*"/g, " ");
  let count = 0;
  count += (unquoted.match(/\bAND\b/g) || []).length;
  count += (unquoted.match(/\bOR\b/g) || []).length;
  count += (unquoted.match(/\bNOT\b/g) || []).length;
  return count;
}

function removeSegment(text: string, segment: string): string {
  if (!segment) return text;
  const esc = segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let out = text.replace(new RegExp(`\\s*\\bAND\\b\\s*${esc}`), "");
  if (out === text) out = text.replace(new RegExp(`${esc}\\s*\\bAND\\b\\s*`), "");
  if (out === text) out = text.replace(new RegExp(esc), "");
  return out.trim();
}


function SourcePro() {
  const [query, setQuery] = useState<string>(DEFAULT_QUERY);
  const [booleanMode, setBooleanMode] = useState<BooleanMode>("linkedin");
  const changeBooleanMode = (value: string) => {
    if (value !== "linkedin" && value !== "google") return;
    setBooleanMode(value);
    setQuery((current) => convertBooleanMode(current, value));
  };
  const [locations, setLocations] = useState<string[]>([]);
  const [competitive, setCompetitive] = useState<string[]>([]);
  const [education, setEducation] = useState<string[]>([]);
  const [googleOperators, setGoogleOperators] = useState<string[]>([]);
  const [experienceSyntax, setExperienceSyntax] = useState<string[]>([]);
  const [productCompany, setProductCompany] = useState<string[]>([]);


  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const loaded = Array.isArray(parsed) ? parsed.filter((h) => typeof h === "string") : [];
      setHistory(loaded);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  const restoreHistory = (item: string) => {
    prevOperatorsRef.current = "";
    prevGroupsRef.current = [];
    setQuery(convertBooleanMode(item, booleanMode));
    setLocations([]);
    setCompetitive([]);
    setEducation([]);
    setGoogleOperators([]);
    setExperienceSyntax([]);
    setProductCompany([]);
  };

  const removeHistory = (item: string) => {
    setHistory((prev) => prev.filter((h) => h !== item));
  };

  const clearHistory = () => setHistory([]);

  const toggle = (list: string[], setList: (v: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  const prevOperatorsRef = useRef<string>("");
  const prevGroupsRef = useRef<string[]>([]);
  const prevExpRef = useRef<string[]>([]);
  useEffect(() => {
    const opPrefix = googleOperators.join(" ");
    const nextGroups = [buildGroup(locations), buildGroup(competitive), buildGroup(education), buildGroup(productCompany)].filter(Boolean);
    const nextExp = experienceSyntax;
    const prevOp = prevOperatorsRef.current;
    const prevGroups = prevGroupsRef.current;
    const prevExp = prevExpRef.current;

    const sameList = (a: string[], b: string[]) =>
      a.length === b.length && a.every((v, idx) => v === b[idx]);
    if (prevOp === opPrefix && sameList(prevGroups, nextGroups) && sameList(prevExp, nextExp)) return;

    prevOperatorsRef.current = opPrefix;
    prevGroupsRef.current = nextGroups;
    prevExpRef.current = nextExp;

    setQuery((q) => {
      let base = convertBooleanMode(q, "linkedin");
      if (prevOp && base.startsWith(prevOp)) base = base.slice(prevOp.length).trim();
      for (const g of prevGroups) base = removeSegment(base, g);
      for (const s of prevExp) base = removeSegment(base, convertBooleanMode(s, "linkedin"));
      if (opPrefix) base = `${opPrefix} ${base}`;
      const core = [base.trim(), ...nextGroups].filter(Boolean).join(" AND ");
      return convertBooleanMode([core, ...nextExp].filter(Boolean).join(" "), booleanMode);
    });
  }, [googleOperators, locations, competitive, education, experienceSyntax, productCompany, booleanMode]);

  const opPrefix = googleOperators.join(" ");
  const expSuffix = experienceSyntax.join(" ");
  const composed = useMemo(() => {
    let base = convertBooleanMode(query, "linkedin");
    if (opPrefix && base.startsWith(opPrefix)) base = base.slice(opPrefix.length).trim();
    for (const snip of experienceSyntax) base = removeSegment(base, convertBooleanMode(snip, "linkedin"));
    return base.trim();
  }, [query, opPrefix, experienceSyntax]);

  const github = useMemo(
    () => appendSyntax(toGitHubXRay(composed), expSuffix),
    [composed, expSuffix],
  );
  const google = useMemo(() => {
    const base = toGoogleXRay(composed);
    const prefix = googleOperators.join(" ");
    const merged = !prefix ? base : !base ? prefix : `${prefix} ${base}`;
    return appendSyntax(merged, expSuffix);
  }, [composed, googleOperators, expSuffix]);
  const linkedin = useMemo(
    () => appendSyntax(toLinkedInBoolean(composed), expSuffix),
    [composed, expSuffix],
  );

  const nested = useMemo(
    () => appendSyntax(toNestedSearch(composed), expSuffix),
    [composed, expSuffix],
  );
  const operatorCount = useMemo(() => countOperators(convertBooleanMode(query, "linkedin")), [query]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const id = setTimeout(() => {
      setHistory((prev) => {
        if (prev[0] === trimmed) return prev;
        const next = [trimmed, ...prev.filter((h) => h !== trimmed)];
        return next.slice(0, MAX_HISTORY);
      });
    }, 1200);
    return () => clearTimeout(id);
  }, [query]);

  const scrollToBuilder = () => {
    document.getElementById("builder")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [operatorsOpen, setOperatorsOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
  }, [theme]);




  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 sm:px-6 sm:grid-cols-[1fr_auto_1fr]">
          <a href="#top" className="flex min-w-0 items-center gap-2.5">
            <div className="h-10 w-10 shrink-0 rounded-full ring-1 ring-border overflow-hidden">
              <img src={sourceProLogo.url} alt="Win Talents" className="h-full w-full object-cover" />
            </div>
            <span className="truncate text-base font-semibold tracking-tight">Win Talents</span>
          </a>

          <div className="flex items-center justify-end gap-2 sm:contents">
            <div className="flex items-center gap-2 sm:justify-self-center">
              <ConnectChip
                href="https://www.linkedin.com/in/soorajdsharma/"
                icon={
                  <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                    <rect width="24" height="24" rx="4" fill="#0A66C2" />
                    <path
                      fill="white"
                      d="M7.1 9.5h2.6v8.2H7.1V9.5zm1.3-4.1a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM11.4 9.5H13.9v1.12h.04c.35-.63 1.2-1.3 2.47-1.3 2.64 0 3.13 1.6 3.13 3.68v4.7h-2.6v-4.17c0-1 -.02-2.28-1.4-2.28-1.4 0-1.62 1.08-1.62 2.2v4.25h-2.6V9.5z"
                    />
                  </svg>
                }
                label="LinkedIn"
              />
              <ConnectChip
                href="https://github.com/soorajdsharma"
                icon={
                  <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                    <rect width="24" height="24" rx="6" fill="black" />
                    <path transform="translate(3 3) scale(0.75)" fill="white" d="M12 .5C5.73.5.75 5.48.75 11.75c0 4.94 3.2 9.13 7.64 10.61.56.1.77-.24.77-.54 0-.27-.01-1-.02-1.96-3.11.67-3.77-1.5-3.77-1.5-.51-1.29-1.25-1.63-1.25-1.63-1.02-.7.08-.68.08-.68 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.27.93.1-.73.39-1.22.71-1.5-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.16-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.09 1.15.9-.25 1.86-.38 2.82-.38.96 0 1.92.13 2.82.38 2.15-1.45 3.09-1.15 3.09-1.15.61 1.54.23 2.68.11 2.96.72.78 1.16 1.78 1.16 3 0 4.29-2.62 5.24-5.11 5.51.4.35.76 1.03.76 2.08 0 1.5-.01 2.71-.01 3.08 0 .3.2.65.78.54 4.43-1.48 7.63-5.67 7.63-10.61C23.25 5.48 18.27.5 12 .5z" />
                  </svg>
                }
                label="GitHub"
              />
              <ConnectChip
                href="https://medium.com/@surajdsharma"
                icon={
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    aria-hidden="true"
                  >
                    <rect width="24" height="24" rx="6" fill="black" />
                    <ellipse cx="8.5" cy="12" rx="4" ry="4.8" fill="white" />
                    <ellipse cx="15.5" cy="12" rx="2.5" ry="4.3" fill="white" />
                    <ellipse cx="20" cy="12" rx="1.3" ry="3.8" fill="white" />
                  </svg>
                }
                label="Medium"
              />
            </div>
            <div className="flex items-center gap-2 sm:justify-self-end">
              <button
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full overflow-hidden"
              >
                <img src={themeToggle.url} alt="Toggle theme" className="h-full w-full object-cover" />
              </button>
            </div>
          </div>
        </div>
      </header>





      {/* Builder */}
      <section id="builder" className="border-t border-border/60">
        <div className="mx-auto max-w-6xl px-6 pt-3 pb-6">
          <div className="mb-4 text-center">
            <h1 className="font-display text-4xl tracking-tight md:text-5xl inline-flex items-center justify-center gap-3 flex-wrap opacity-0 animate-fade-in-up" style={{ animationFillMode: "forwards" }}>
              <span className="inline-flex items-center gap-2">
                <Sparkles className="h-8 w-8 text-primary" />
                <span className="bg-gradient-to-r from-primary via-chart-3 to-chart-5 bg-clip-text text-transparent font-bold">
                  Win Talents
                </span>
              </span>
              <span className="text-muted-foreground font-light">-</span>
              <span className="text-foreground">Talent Sourcing Assistant</span>
            </h1>
            <p className="mt-2 text-muted-foreground">
              Build LinkedIn X-Ray Search, Google X-Ray and GitHub Boolean queries in seconds. Write your Boolean query below.
            </p>
          </div>


          <div className="space-y-6">
            <div>
              <div className="rounded-xl border border-border bg-card p-1">
                <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
                  <span>Write Your Boolean Below:</span>
                  <div className="order-3 w-full sm:order-none sm:absolute sm:left-1/2 sm:top-1/2 sm:w-auto sm:-translate-x-1/2 sm:-translate-y-1/2 flex justify-center">
                    <Dialog open={operatorsOpen} onOpenChange={setOperatorsOpen}>
                      <DialogTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 font-medium text-foreground transition hover:bg-accent"
                        >
                          <Code2 className="h-3 w-3 text-primary" />
                          Advance Operators
                        </button>
                      </DialogTrigger>
                      <DialogContent className="max-w-3xl">
                        <DialogHeader>
                          <DialogTitle className="text-left">Platform Support</DialogTitle>
                        </DialogHeader>
                        <div className="mt-2 overflow-hidden rounded-lg border border-border">
                          <img
                            src={platformSupport.url}
                            alt="Platform support and operators supported"
                            className="w-full bg-background"
                          />
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      aria-live="polite"
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 font-medium text-foreground"
                      title="Total AND / OR / NOT / parentheses / quotes / wildcards / proximity operators in your current query"
                    >
                      <Sparkles className="h-3 w-3 text-yellow-500" />
                      Operators Used: <span className="tabular-nums">{operatorCount}</span>
                    </span>
                    <button
                      onClick={() => setQuery("")}
                      className="rounded px-2 py-1 transition hover:bg-accent"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="flex justify-start border-b border-border px-3 py-2">
                  <ToggleGroup type="single" value={booleanMode} onValueChange={changeBooleanMode} aria-label="Boolean operator mode" variant="outline" size="sm" className="flex-wrap justify-start">
                    <ToggleGroupItem value="linkedin" aria-label="LinkedIn" className="gap-2 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                      <Linkedin className="h-4 w-4" /> LinkedIn
                    </ToggleGroupItem>
                    <ToggleGroupItem value="google" aria-label="Google Operator" className="gap-2 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                      <Globe className="h-4 w-4" /> Google Operator
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
                <textarea
                  value={query}
                  onChange={(e) => setQuery(convertBooleanMode(e.target.value, booleanMode))}
                  spellCheck={false}
                  placeholder=""
                  className="font-notepad h-40 w-full resize-none bg-transparent p-4 text-base leading-relaxed outline-none sm:text-sm placeholder:text-muted-foreground/60"
                />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Tip: Use quotes for exact matches and parentheses to group terms.
              </p>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="space-y-4">
                  <FilterGroup
                    label="Location"
                    options={LOCATION_OPTIONS}
                    selected={locations}
                    onToggle={(v) => toggle(locations, setLocations, v)}
                    onClear={() => setLocations([])}
                    links={LOCATION_SEARCH_LINKS}
                  />
                  <div className="rounded-xl border border-border bg-card p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Search className="h-3.5 w-3.5 text-primary" />
                        <h4 className="text-xs font-semibold">X-Ray Site to Source Candidate</h4>
                      </div>
                      {googleOperators.length > 0 && (
                        <button
                          onClick={() => setGoogleOperators([])}
                          className="text-xs text-muted-foreground transition hover:text-foreground"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                      Predefined site operators for Google X-Ray searches. Click to apply.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {GOOGLE_XRAY_OPERATORS.map((op) => {
                        const active = googleOperators.includes(op);
                        return (
                          <button
                            key={op}
                            type="button"
                            onClick={() => toggle(googleOperators, setGoogleOperators, op)}
                            className={`rounded-lg border px-3 py-2 text-xs font-mono font-medium transition ${
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                            }`}
                          >
                            {op}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                </div>
                <div className="space-y-4">
                  <FilterGroup
                    label="Competitive Programming"
                    options={COMPETITIVE_PROGRAMMING_OPTIONS}
                    selected={competitive}
                    onToggle={(v) => toggle(competitive, setCompetitive, v)}
                    onClear={() => setCompetitive([])}
                    onSelectAll={() => setCompetitive(COMPETITIVE_PROGRAMMING_OPTIONS)}
                  />
                  <div className="rounded-xl border border-border bg-card p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Layers className="h-3.5 w-3.5 text-primary" />
                        <h4 className="text-xs font-semibold">Years of experience Syntax</h4>
                      </div>
                      {experienceSyntax.length > 0 && (
                        <button
                          onClick={() => setExperienceSyntax([])}
                          className="text-xs text-muted-foreground transition hover:text-foreground"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                      Ready-made experience operators. Click to apply, copy to use anywhere.
                    </p>
                    <div className="space-y-2">
                      {EXPERIENCE_SYNTAX_OPTIONS.map((snip) => (
                        <SyntaxRow
                          key={snip}
                          text={snip}
                          active={experienceSyntax.includes(snip)}
                          onToggle={() => toggle(experienceSyntax, setExperienceSyntax, snip)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <FilterGroup
                label="Education"
                options={EDUCATION_OPTIONS}
                selected={education}
                onToggle={(v) => toggle(education, setEducation, v)}
                onClear={() => setEducation([])}
                onSelectAll={() => setEducation(EDUCATION_OPTIONS)}
              />
              <FilterGroup
                label="Product Company LinkedIn Filter"
                options={PRODUCT_COMPANY_OPTIONS}
                selected={productCompany}
                onToggle={(v) => toggle(productCompany, setProductCompany, v)}
                onClear={() => setProductCompany([])}
                onSelectAll={() => setProductCompany(PRODUCT_COMPANY_OPTIONS)}
                links={LOCATION_SEARCH_LINKS}
              />
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-medium text-muted-foreground">
                <a
                  href="https://claude.ai/artifact/KRHWJVoym4VJYvxHtDEhFY"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
                >
                  Generated Searches
                </a>
              </h3>

              <ResultCard
                title="Google X-Ray"
                description="Optimized Google X-Ray query."
                icon={<GoogleGIcon className="h-5 w-5" />}
                iconHref="https://programmablesearchengine.google.com/controlpanel/create"
                value={google}
                searchUrl={`https://www.google.com/search?q=${encodeURIComponent(google)}`}
              />
              <ResultCard
                title="LinkedIn Boolean"
                description="LinkedIn-compatible Boolean syntax."
                icon={<LinkedInBrandIcon className="h-5 w-5" />}
                iconHref="https://chatgpt.com/g/g-695f6ccd93988191af2dbec563d72a1b-naukrigpt"
                value={linkedin}
                searchUrl={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(linkedin)}`}
              />
              <ResultCard
                title="LinkedIn Leakage"
                description="Bypass LinkedIn Limitation"
                icon={<LinkedInBrandIcon className="h-5 w-5" />}
                iconHref="https://chatgpt.com/g/g-68025e7666d881919b331a9188b9226f-sourcegpt"
                value={nested}
                searchUrl={`https://www.google.com/search?q=${encodeURIComponent(nested)}`}
              />
              <ResultCard
                title="GitHub X-Ray"
                description="Ready-to-use GitHub X-Ray search."
                icon={<GitHubBrandIcon className="h-5 w-5" />}
                iconHref="https://github.com/search/advanced"
                value={github}
                searchUrl={`https://www.google.com/search?q=${encodeURIComponent(github)}`}
              />

              <div className="rounded-xl border border-border bg-card p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold">Boolean Search History</h3>
                  </div>
                  {history.length > 0 && (
                    <button
                      onClick={clearHistory}
                      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Clear all
                    </button>
                  )}
                </div>
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recent Boolean searches. Build a query above to see your last 5 searches here.</p>
                ) : (
                  <ul className="space-y-2">
                    {history.map((item, idx) => (
                      <HistoryRow
                        key={`${item}-${idx}`}
                        item={item}
                        onRestore={() => restoreHistory(item)}
                        onRemove={() => removeHistory(item)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>


        </div>
      </section>


      {/* Connect / Footer */}
      <footer id="connect" className="border-t border-border/60">
        <div className="mx-auto max-w-6xl px-6 py-8">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-full ring-1 ring-border overflow-hidden">
                  <img src={sourceProLogo.url} alt="Win Talents" className="h-full w-full object-cover" />
                </div>
                <span className="text-base font-semibold">Win Talents</span>
              </div>
              <p className="mt-3 max-w-sm text-sm text-muted-foreground">
                Developed by a Recruiter, for Recruiters.
              </p>
              <a
                href="https://www.linkedin.com/in/soorajdsharma/"
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-sm font-medium hover:text-primary transition"
              >
                Suraj Sharma <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div>
              <h3 className="text-sm font-medium">Connect</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li>
                  <a className="inline-flex items-center gap-2 text-muted-foreground transition hover:text-foreground" href="mailto:sharmasoorajd@gmail.com">
                    <Mail className="h-4 w-4" /> sharmasoorajd@gmail.com
                  </a>
                </li>
                <li>
                  <a className="inline-flex items-center gap-2 text-muted-foreground transition hover:text-foreground" href="https://x.com/soorajdsharma" target="_blank" rel="noreferrer">
                    <Twitter className="h-4 w-4" /> x.com/soorajdsharma
                  </a>
                </li>
                <li>
                  <a className="inline-flex items-center gap-2 text-muted-foreground transition hover:text-foreground" href="https://github.com/soorajdsharma" target="_blank" rel="noreferrer">
                    <Github className="h-4 w-4" /> github.com/soorajdsharma
                  </a>
                </li>
                <li>
                  <a className="inline-flex items-center gap-2 text-muted-foreground transition hover:text-foreground" href="https://medium.com/@surajdsharma" target="_blank" rel="noreferrer">
                    <Globe className="h-4 w-4" /> medium.com/@surajdsharma
                  </a>
                </li>


              </ul>
            </div>
          </div>
          <div className="mt-10 border-t border-border/60 pt-6 text-center text-xs text-muted-foreground">
            © {new Date().getFullYear()} Win Talents. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}




function GoogleGIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 16 19 13 24 13c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.1 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.6 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.6l6.2 5.2C41.9 35.2 44 30 44 24c0-1.3-.1-2.4-.4-3.5z"/>
    </svg>
  );
}

function LinkedInBrandIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="24" height="24" rx="4" fill="#0A66C2" />
      <path fill="#fff" d="M7.1 9.5h2.6V18H7.1V9.5zM8.4 6a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM11.4 9.5h2.5v1.2h.04c.35-.66 1.2-1.36 2.47-1.36 2.64 0 3.13 1.74 3.13 4v4.66h-2.6v-4.13c0-.99-.02-2.26-1.38-2.26-1.38 0-1.6 1.08-1.6 2.19V18h-2.6V9.5z"/>
    </svg>
  );
}

function GitHubBrandIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path fill="#181717" fillRule="evenodd" clipRule="evenodd" d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56 0-.27-.01-1-.02-1.96-3.2.7-3.87-1.54-3.87-1.54-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18.92-.26 1.91-.39 2.89-.39.98 0 1.97.13 2.89.39 2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.25 5.68.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.13 0 .31.21.67.8.56C20.21 21.39 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5z"/>
    </svg>
  );
}


function ResultCard({
  title,
  description,
  icon,
  iconHref,
  value,
  searchUrl,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  iconHref?: string;
  value: string;
  searchUrl: string;
}) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const displayValue = draft !== null ? draft : value;
  const liveSearchUrl = draft !== null
    ? searchUrl.replace(/q=[^&]*/, `q=${encodeURIComponent(draft)}`).replace(/keywords=[^&]*/, `keywords=${encodeURIComponent(draft)}`)
    : searchUrl;

  const copy = async () => {
    if (!displayValue) return;
    try {
      await copyText(displayValue);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const startEdit = () => {
    setDraft(displayValue);
    setIsEditing(true);
  };

  const resetEdit = () => {
    setDraft(null);
    setIsEditing(false);
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 transition hover:border-primary/40">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {iconHref ? (
            <a
              href={iconHref}
              target="_blank"
              rel="noreferrer"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-border transition hover:ring-primary/40"
            >
              {icon}
            </a>
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-border">
              {icon}
            </div>
          )}
          <div>
            <h4 className="text-sm font-semibold">
              {title}
              {draft !== null && (
                <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
                  Edited
                </span>
              )}
              <span
                className="ml-2 inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                title="AND / OR / NOT operators used"
              >
                Operators: <span className="tabular-nums text-foreground">{countOperators(displayValue)}</span>
              </span>
            </h4>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {draft !== null && (
            <button
              onClick={resetEdit}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium transition hover:bg-accent"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
          <button
            onClick={() => (isEditing ? setIsEditing(false) : startEdit())}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-accent"
          >
            {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            {isEditing ? "Done" : "Edit"}
          </button>
          <a
            href={displayValue ? liveSearchUrl : undefined}
            target="_blank"
            rel="noreferrer"
            aria-disabled={!displayValue}
            className={`inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium transition hover:bg-accent ${!displayValue ? "pointer-events-none opacity-50" : ""}`}
          >
            <Search className="h-3.5 w-3.5" /> Open
          </a>
          <button
            onClick={copy}
            disabled={!displayValue}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-accent disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {isEditing ? (
        <textarea
          value={draft ?? ""}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          className="mt-4 h-40 w-full resize-none rounded-lg bg-muted p-3 font-mono text-base leading-relaxed text-foreground outline-none ring-1 ring-primary/40 focus:ring-2 focus:ring-primary sm:text-xs"
        />
      ) : (
        <pre className="mt-4 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed text-foreground">
          {displayValue || "—"}
        </pre>
      )}
    </div>
  );
}

function FilterGroup({
  label,
  options,
  selected,
  onToggle,
  onClear,
  onSelectAll,
  links,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
  onSelectAll?: () => void;
  links?: Record<string, string[]>;
}) {
  const allSelected = selected.length === options.length && options.length > 0;
  return (
    <div className="mt-4 rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground">
          {label}
        </h4>
        <div className="flex items-center gap-3">
          {onSelectAll && !allSelected && (
            <button
              onClick={onSelectAll}
              className="text-xs font-medium text-primary transition hover:text-primary/80"
            >
              Select All
            </button>
          )}
          {selected.length > 0 && (
            <button
              onClick={onClear}
              className="text-xs text-muted-foreground transition hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = selected.includes(opt);
          const hrefs = links?.[opt] ?? [];
          return (
            <span
              key={opt}
              className={`inline-flex items-center rounded-full border text-xs font-medium transition ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
              }`}
            >
              <button
                type="button"
                onClick={() => onToggle(opt)}
                className={`rounded-full py-1 font-medium outline-none ${
                  hrefs.length ? "pl-3 pr-2" : "px-3"
                }`}
              >
                {opt}
              </button>
              {hrefs.map((href, i) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open ${opt} search ${i + 1} on LinkedIn`}
                  className="rounded-full py-1 pl-0.5 pr-3 opacity-70 transition hover:opacity-100"
                >
                  <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function HistoryRow({
  item,
  onRestore,
  onRemove,
}: {
  item: string;
  onRestore: () => void;
  onRemove: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const ok = await copyText(item);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <li className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3 transition hover:border-primary/40">
      <button
        onClick={onRestore}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
        title="Restore this search"
      >
        <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-xs">{item}</span>
      </button>
      <button
        onClick={copy}
        aria-label="Copy this search"
        title="Copy this search"
        className={`shrink-0 rounded-md p-1.5 opacity-100 transition hover:bg-accent ${
          copied ? "text-primary" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <button
        onClick={onRemove}
        aria-label="Remove from history"
        className="shrink-0 rounded-md p-1.5 text-muted-foreground opacity-100 transition hover:bg-accent hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

function SyntaxRow({
  text,
  active,
  onToggle,
}: {
  text: string;
  active: boolean;
  onToggle: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className={`flex items-stretch gap-1 rounded-lg border transition ${
        active ? "border-primary bg-primary/5" : "border-border bg-background hover:border-primary/40"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={active}
        className={`min-w-0 flex-1 px-3 py-2 text-left font-mono text-[11px] leading-snug break-words transition ${
          active ? "text-primary" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {text}
      </button>
      <button
        type="button"
        onClick={copy}
        aria-label="Copy this syntax"
        title="Copy this syntax"
        className="shrink-0 rounded-r-lg px-2 text-muted-foreground transition hover:bg-accent hover:text-foreground"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

function ConnectChip({
  href,
  icon,
  label,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
}) {
  const isExternal = href.startsWith("http");
  return (
    <a
      href={href}
      target={isExternal ? "_blank" : undefined}
      rel={isExternal ? "noreferrer" : undefined}
      aria-label={label}
      title={label}
      className="inline-flex items-center justify-center rounded-md border border-border bg-card p-2 text-foreground transition hover:border-primary/40 hover:bg-accent"
    >
      {icon}
    </a>
  );
}

