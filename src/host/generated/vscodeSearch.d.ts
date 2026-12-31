/** VS Code's replace.ts and queryBuilder.ts: see scripts/build-search.js. */
export class ReplacePattern {
  constructor(replaceString: string, searchPatternInfo: {pattern: string; isRegExp?: boolean; isCaseSensitive?: boolean; isWordMatch?: boolean});
  readonly pattern: string;
  getReplaceString(text: string, preserveCase?: boolean): string | null;
}

export function searchGlobs(text: string): string[];
