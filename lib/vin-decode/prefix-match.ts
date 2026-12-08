export type PrefixRule = {
  prefix: string;
  model: string;
  body?: string;
  drive?: string;
  chassis?: string;
  /** Verified production window — used to resolve ISO year without cycle guessing. */
  yearFrom?: number;
  yearTo?: number;
};

type TrieNode<T extends PrefixRule> = {
  /** Child keyed by next VIN character. */
  kids: Map<string, TrieNode<T>>;
  /** Rule that ends at this node (longest match when deepest). */
  rule: T | null;
};

const TRIE_BY_RULES = new WeakMap<object, TrieNode<PrefixRule>>();

function buildTrie<T extends PrefixRule>(rules: readonly T[]): TrieNode<T> {
  const root: TrieNode<T> = { kids: new Map(), rule: null };
  for (const rule of rules) {
    let node = root;
    for (const ch of rule.prefix) {
      let next = node.kids.get(ch);
      if (!next) {
        next = { kids: new Map(), rule: null };
        node.kids.set(ch, next);
      }
      node = next;
    }
    // Exact same prefix: last writer wins (same as prior linear + sort stability).
    node.rule = rule;
  }
  return root;
}

function matchTrie<T extends PrefixRule>(vin: string, root: TrieNode<T>): T | null {
  let node: TrieNode<T> = root;
  let best: T | null = null;
  const n = vin.length;
  for (let i = 0; i < n; i++) {
    const next = node.kids.get(vin[i]!);
    if (!next) break;
    node = next;
    if (node.rule) best = node.rule;
  }
  return best;
}

/**
 * Pre-sort longest-first and build a character trie once at module load.
 * Avoids per-decode O(rules) scans on large brand tables.
 */
export function compilePrefixRules<T extends PrefixRule>(rules: T[]): readonly T[] {
  const sorted = Object.freeze(
    [...rules].sort((a, b) => b.prefix.length - a.prefix.length),
  ) as readonly T[];
  TRIE_BY_RULES.set(sorted as object, buildTrie(sorted));
  return sorted;
}

/** Longest matching prefix rule — trie when compiled, linear fallback otherwise. */
export function matchLongestPrefix(
  vin: string,
  rules: readonly PrefixRule[],
): PrefixRule | null {
  const trie = TRIE_BY_RULES.get(rules as object);
  if (trie) return matchTrie(vin, trie);
  for (const rule of rules) {
    if (vin.startsWith(rule.prefix)) return rule;
  }
  return null;
}
