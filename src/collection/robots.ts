import { CollectionError } from './types';

interface Group {
  agents: string[];
  rules: { allow: boolean; pattern: string }[];
  delay: number;
}
function octets(value: string) {
  try {
    return encodeURI(
      value.replace(/%[a-f\d]{2}/gi, (m) => {
        const code = Number.parseInt(m.slice(1), 16);
        return /[A-Za-z0-9._~-]/.test(String.fromCharCode(code))
          ? String.fromCharCode(code)
          : m.toUpperCase();
      }),
    ).replaceAll('%25', '%');
  } catch {
    throw new CollectionError('robots-denied');
  }
}
function matches(p: string, s: string) {
  let i = 0,
    j = 0,
    star = -1,
    mark = 0;
  while (j < s.length) {
    if (p[i] === s[j]) {
      i++;
      j++;
    } else if (p[i] === '*') {
      star = i++;
      mark = j;
    } else if (star >= 0) {
      i = star + 1;
      j = ++mark;
    } else return false;
  }
  while (p[i] === '*') i++;
  return i === p.length;
}
export function robotsPolicy(
  text: string,
  url: string,
  agent = 'AstroEventsJP',
) {
  if (text.length > 65536) throw new CollectionError('robots-denied');
  const groups: Group[] = [];
  let current: Group | null = null,
    hasRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase(),
      value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!current || hasRules) {
        current = { agents: [], rules: [], delay: 0 };
        groups.push(current);
        hasRules = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow')) {
      hasRules = true;
      if (value) {
        if (value.length > 2048 || current.rules.length >= 1000)
          throw new CollectionError('robots-denied');
        current.rules.push({ allow: key === 'allow', pattern: value });
      }
    } else if (
      current &&
      key === 'crawl-delay' &&
      /^\d+(?:\.\d+)?$/.test(value)
    ) {
      hasRules = true;
      current.delay = Math.max(current.delay, Math.ceil(Number(value) * 1000));
    }
  }
  const lowerAgent = agent.toLowerCase();
  let bestAgent = -1;
  const chosen: Group[] = [];
  for (const group of groups) {
    let score = -1;
    for (const candidate of group.agents) {
      if (candidate === '*' || lowerAgent.includes(candidate))
        score = Math.max(score, candidate === '*' ? 0 : candidate.length);
    }
    if (score < 0 || score < bestAgent) continue;
    if (score > bestAgent) {
      chosen.length = 0;
      bestAgent = score;
    }
    chosen.push(group);
  }
  const { pathname, search } = new URL(url);
  const path = octets(pathname + search);
  let allowed = true;
  let bestLength = -1;
  let crawlDelayMs = 0;
  for (const group of chosen) {
    crawlDelayMs = Math.max(crawlDelayMs, group.delay);
    for (const { allow, pattern } of group.rules) {
      const exact = pattern.endsWith('$');
      const rule = octets(exact ? pattern.slice(0, -1) : pattern);
      if (!matches(exact ? rule : rule + '*', path)) continue;
      const length = rule.replace(/[*$]/g, '').length;
      if (length > bestLength || (length === bestLength && allow)) {
        allowed = allow;
        bestLength = length;
      }
    }
  }
  return { allowed, crawlDelayMs };
}
