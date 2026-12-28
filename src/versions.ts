interface V { nums: number[]; pre: string[] }

export function parseVersion(v: string): V | null {
  const m = v.trim().replace(/^[v=]+/, "").split("+")[0].match(/^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+)|((?:a|b|rc|\.dev|\.post)\d+))?$/);
  return m ? { nums: m[1].split(".").map(Number), pre: m[2] ? m[2].split(".") : m[3] ? [m[3]] : [] } : null;
}

/** Below 0 when a is older than b, null when they can't be ordered. 1.0.0-beta.1 < 1.0.0-beta.2 < 1.0.0. */
export function compare(a: string, b: string): number | null {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d;
  }
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? 0 : 1) - (y.pre.length ? 0 : 1);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export const isStable = (v: string) => { const p = parseVersion(v); return Boolean(p && !p.pre.length); };
export const isMajor = (from: string, to: string) => {
  const a = parseVersion(from)?.nums, b = parseVersion(to)?.nums;
  if (!a || !b) return false;
  return a[0] !== b[0] || (a[0] === 0 && (a[1] ?? 0) !== (b[1] ?? 0));
};
export const newest = (vs: string[]) => vs.filter((v) => parseVersion(v)).sort((a, b) => compare(b, a) ?? 0)[0] as string | undefined;
