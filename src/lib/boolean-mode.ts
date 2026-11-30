export type BooleanMode = "linkedin" | "google";

// Preserve quoted phrases, lowercase keywords, and OR inside larger words.
export function convertBooleanMode(input: string, mode: BooleanMode): string {
  return input.replace(/"[^"]*"|\bOR\b|\|/g, (token) => {
    if (token.startsWith('"')) return token;
    return mode === "google" ? "|" : "OR";
  });
}