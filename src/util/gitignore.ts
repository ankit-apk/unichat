/**
 * Gitignore-style matching (last-match wins, negation, **, directory rules).
 * Not a full git implementation, but closer than naive prefix checks.
 */

export function parseGitignore(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const t = line.replace(/\r$/, "");
    if (!t.trim() || t.trimStart().startsWith("#")) continue;
    out.push(t);
  }
  return out;
}

/**
 * Return true if path is ignored by the pattern list (last matching rule wins).
 * `rel` must be posix relative without leading "./".
 */
export function isIgnoredByGitignore(
  rel: string,
  patterns: string[],
): boolean {
  let ignored = false;
  const basenames = rel.split("/");
  for (const raw of patterns) {
    let neg = false;
    let p = raw.trim();
    if (!p) continue;
    if (p.startsWith("!")) {
      neg = true;
      p = p.slice(1);
    }
    // Un-escape rare \# etc. — keep simple
    p = p.replace(/\\([\\#!])/g, "$1");

    const dirOnly = p.endsWith("/");
    if (dirOnly) p = p.slice(0, -1);

    const anchored = p.startsWith("/");
    if (anchored) p = p.slice(1);

    const matched = matchGitPattern(p, rel, basenames, {
      anchored,
      dirOnly,
    });
    if (matched) ignored = !neg;
  }
  return ignored;
}

function matchGitPattern(
  pattern: string,
  rel: string,
  basenames: string[],
  opts: { anchored: boolean; dirOnly: boolean },
): boolean {
  // Directory-only: match path or any file under that directory
  if (opts.dirOnly) {
    if (matchOne(pattern, rel, opts.anchored)) return true;
    if (rel.startsWith(pattern + "/")) return true;
    // also when pattern is basename-only
    if (!opts.anchored && !pattern.includes("/")) {
      for (let i = 0; i < basenames.length - 1; i++) {
        if (matchSegment(pattern, basenames[i]!)) {
          // directory component match
          return true;
        }
      }
    }
    return false;
  }

  if (matchOne(pattern, rel, opts.anchored)) return true;

  // Unanchored patterns without slash also match basename
  if (!opts.anchored && !pattern.includes("/")) {
    const base = basenames[basenames.length - 1] ?? rel;
    if (matchSegment(pattern, base)) return true;
  }

  // Unanchored with slash: match in any directory level (git behavior for a/b)
  if (!opts.anchored && pattern.includes("/")) {
    // try as suffix path segments
    if (rel.endsWith("/" + pattern) || rel === pattern) return true;
    // or anywhere
    const re = globToRegExp("**/" + pattern);
    if (re.test(rel)) return true;
  }

  return false;
}

function matchOne(pattern: string, rel: string, anchored: boolean): boolean {
  if (anchored) {
    return globToRegExp(pattern).test(rel);
  }
  // try full path
  if (globToRegExp(pattern).test(rel)) return true;
  if (globToRegExp("**/" + pattern).test(rel)) return true;
  return false;
}

function matchSegment(pattern: string, segment: string): boolean {
  return globToRegExp(pattern).test(segment);
}

function globToRegExp(glob: string): RegExp {
  let s = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        s += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else {
        s += "[^/]*";
      }
    } else if (c === "?") {
      s += "[^/]";
    } else if ("+.^${}()|[]\\".includes(c)) {
      s += "\\" + c;
    } else {
      s += c;
    }
  }
  return new RegExp(`^${s}$`);
}
