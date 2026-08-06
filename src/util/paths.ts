/**
 * Path safety: resolve under roots, detect escapes/symlinks, case collisions.
 * Used by ACP fs gates and journaled apply destination checks.
 */
import path from "node:path";
import { realpathSync, lstatSync, existsSync } from "node:fs";

export class PathEscapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathEscapeError";
  }
}

/**
 * Resolve path safely under allowed roots.
 * Handles parent symlinks by realpath of existing prefixes.
 */
export function resolveUnderRoots(
  relativeOrAbsolute: string,
  roots: string[],
  opts: { mustExist?: boolean } = {},
): { absolute: string; root: string; relative: string } {
  const normalizedRoots = roots.map((r) => path.resolve(r));

  let candidate = path.isAbsolute(relativeOrAbsolute)
    ? path.resolve(relativeOrAbsolute)
    : null;

  if (!candidate) {
    // Try each root for relative paths
    for (const root of normalizedRoots) {
      const joined = path.resolve(root, relativeOrAbsolute);
      try {
        const result = assertInsideRoot(joined, root, opts.mustExist);
        return {
          absolute: result,
          root,
          relative: path.relative(root, result).split(path.sep).join("/"),
        };
      } catch {
        continue;
      }
    }
    throw new PathEscapeError(
      `Path not under any allowed root: ${relativeOrAbsolute}`,
    );
  }

  for (const root of normalizedRoots) {
    try {
      const result = assertInsideRoot(candidate, root, opts.mustExist);
      return {
        absolute: result,
        root,
        relative: path.relative(root, result).split(path.sep).join("/"),
      };
    } catch {
      /* try next */
    }
  }
  throw new PathEscapeError(`Absolute path escapes all roots: ${candidate}`);
}

export function assertInsideRoot(
  absolutePath: string,
  root: string,
  mustExist = false,
): string {
  const rootResolved = path.resolve(root);
  let rootReal = rootResolved;
  try {
    rootReal = realpathSync(rootResolved);
  } catch {
    /* root may not exist yet */
  }

  // Walk parents for symlink escape on existing prefixes
  const abs = path.resolve(absolutePath);
  const parts = abs.split(path.sep);
  let built = parts[0] === "" ? path.sep : parts[0];
  for (let i = 1; i < parts.length; i++) {
    built = path.join(built, parts[i]!);
    if (existsSync(built)) {
      const st = lstatSync(built);
      if (st.isSymbolicLink()) {
        try {
          const real = realpathSync(built);
          if (!isSubpath(real, rootReal) && !isSubpath(real, rootResolved)) {
            // Symlink target must stay in root if it points outside intermediate
            const rest = parts.slice(i + 1).join(path.sep);
            const target = rest ? path.join(real, rest) : real;
            if (!isSubpath(target, rootReal) && !isSubpath(path.resolve(target), rootReal)) {
              throw new PathEscapeError(
                `Symlink escape via ${built} -> ${real}`,
              );
            }
          }
        } catch (e) {
          if (e instanceof PathEscapeError) throw e;
        }
      }
    }
  }

  let finalPath = abs;
  if (existsSync(abs)) {
    try {
      finalPath = realpathSync(abs);
    } catch {
      finalPath = abs;
    }
  } else if (mustExist) {
    throw new PathEscapeError(`Path does not exist: ${abs}`);
  } else {
    // Resolve existing parent
    let parent = path.dirname(abs);
    while (parent !== path.dirname(parent)) {
      if (existsSync(parent)) {
        try {
          const realParent = realpathSync(parent);
          finalPath = path.join(realParent, path.relative(parent, abs));
        } catch {
          /* keep abs */
        }
        break;
      }
      parent = path.dirname(parent);
    }
  }

  if (!isSubpath(finalPath, rootReal) && !isSubpath(finalPath, rootResolved)) {
    throw new PathEscapeError(
      `Path ${finalPath} is outside root ${rootReal}`,
    );
  }
  return finalPath;
}

export function isSubpath(child: string, parent: string): boolean {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  if (c === p) return true;
  const rel = path.relative(p, c);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Normalize to POSIX-style relative path for inventories. */
export function toPosixRel(p: string): string {
  return p.split(path.sep).join("/").replace(/^\.\//, "");
}

/** Detect case-only collision among paths (for case-insensitive FS). */
export function findCaseCollisions(paths: string[]): string[][] {
  const map = new Map<string, string[]>();
  for (const p of paths) {
    const key = p.toLowerCase();
    const list = map.get(key) ?? [];
    list.push(p);
    map.set(key, list);
  }
  return [...map.values()].filter((g) => new Set(g).size > 1);
}
