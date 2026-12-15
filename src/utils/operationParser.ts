export interface ParsedOperationComponent {
  key: string;
  label: string;
}

export function splitOperationLines(rawOperation: string | undefined | null): string[] {
  return (rawOperation || '')
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function formatOperationDisplay(rawOperation: string | undefined | null): string {
  return splitOperationLines(rawOperation).join(' + ');
}

export const DEFAULT_OPERATION_LINES = 1;
export const MAX_OPERATION_LINES = 6;
export const MAX_OPERATION_CHARS = 300;

export function parseOperationEditorLines(
  rawOperation: string | undefined | null,
  minLines = DEFAULT_OPERATION_LINES,
  maxLines = MAX_OPERATION_LINES,
): string[] {
  const parts = (rawOperation || '').split(/\r?\n/);
  while (parts.length < minLines) parts.push('');
  return parts.slice(0, maxLines);
}

export function serializeOperationEditorLines(
  lines: string[],
  maxChars = MAX_OPERATION_CHARS,
): string {
  const cleaned = lines.map((line) => line.replace(/[\r\n]+/g, ' '));
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].trim() === '') {
    cleaned.pop();
  }
  return cleaned.join('\n').slice(0, maxChars);
}

const SINGLE_PHRASE_PATTERNS: RegExp[] = [
  /^(?:i\s*&\s*d|incision\s+(?:and|&)\s+drainage)$/i,
  /^(?:d\s*&\s*c|dilat?ation\s+(?:and|&)\s+curettage)$/i,
  /^(?:t\s*&\s*a|tonsillectomy\s+(?:and|&)\s+adenoidectomy)$/i,
  /^(?:open|closed?)\s+reduction\s+(?:and|&)\s+(?:internal\s+fixation|immobilization|casting)$/i,
  /^plate\s+(?:and|&)\s+screws?$/i,
];

// Hardware, implants, drains, or fixation details that qualify a single procedure
// (e.g. "ORIF c PFNA", "ORIF c P/S", "ORIF c K-wire", "Hernioplasty c mesh")
// and must NOT be counted as standalone surgical procedures.
const NON_PROCEDURE_MODIFIER_RE =
  /^(?:p\/s|ps|p\s*&\s*s|pfna|k-?wire|kwire|k\s+wire|kw|dhs|dcs|imn|iln|lcp|lclp|t-?plate|y-?plate|plate(?:\s*(?:and|&)\s*screws?)?|screws?|plating|nails?|nailing|pins?|pinning|wires?|wiring|tbw|tension\s*band(?:\s*wiring)?|anchors?|suture\s*anchors?|rods?|pedicle\s*screws?|cages?|spacers?|cements?|bone\s*cement|pmma|slabs?|long\s*leg\s*slab|short\s*leg\s*slab|casts?|splints?|braces?|ex-?fix|external\s*fixator|prosthes(?:is|es)|mesh(?:es)?|hernia\s*mesh|plug|stents?|dj\s*stent|double\s*j\s*stent|ureteral\s*stent|vac|vacuum|npwt|drains?|penrose(?:\s*drain)?|redivac|icd|ng\s*tube|foley(?:\s*catheter)?|catheters?|bone\s*grafts?|iliac\s*bone\s*grafts?|primary\s*sutures?|sutures?|biops(?:y|ies)|bx|fixation|internal\s*fixation|immobilization|decompression|instrumentation|fusion|closure)$/i;

const HYSTERECTOMY_LEFT_RE = /\b(?:tah|tlh|lavh|vh|hysterectomy)\b/i;
const ADNEXAL_MODIFIER_RE =
  /^(?:bso|uso|rso|lso|so|bilat(?:eral)?\s*salpingo-?oophorectomy|salpingo-?oophorectomy)$/i;

// Standard medical slash abbreviations that must not be split on "/"
const PROTECTED_SLASH_TOKEN_RE =
  /\b(?:c\/s|f\/c|p\/s|i\/d|d\/c|b\/l|r\/o|t\/a|v\/s|n\/g|w\/o|s\/p)\b/gi;

function isSingleFixedPhrase(text: string): boolean {
  const clean = text.trim().replace(/\s+/g, ' ');
  return SINGLE_PHRASE_PATTERNS.some((re) => re.test(clean));
}

function isNonSplitRightModifier(left: string, right: string): boolean {
  const cleanRight = right.trim().replace(/\s+/g, ' ');
  if (!cleanRight) return true;
  if (NON_PROCEDURE_MODIFIER_RE.test(cleanRight)) return true;
  if (HYSTERECTOMY_LEFT_RE.test(left) && ADNEXAL_MODIFIER_RE.test(cleanRight)) {
    return true;
  }
  return false;
}

/**
 * Splits a string on a regex ONLY at parentheses depth 0.
 * Returns alternating [part0, delimiter1, part1, delimiter2, part2, ...].
 */
function splitOutsideParens(input: string, delimiterRe: RegExp): string[] {
  const flags = delimiterRe.flags.includes('g')
    ? delimiterRe.flags
    : `${delimiterRe.flags}g`;
  const re = new RegExp(delimiterRe.source, flags);

  // Compute paren depth at each index
  const depths = new Int16Array(input.length);
  let depth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') depth += 1;
    depths[i] = depth;
    if (ch === ')' && depth > 0) depth -= 1;
  }

  const tokens: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(input)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (depths[match.index] === 0) {
      tokens.push(input.slice(lastIndex, match.index));
      tokens.push(match[0]);
      lastIndex = match.index + match[0].length;
    }
  }
  tokens.push(input.slice(lastIndex));
  return tokens;
}

function splitTokensKeepingModifiers(
  input: string,
  delimiterRe: RegExp,
  options?: { requireMinSideLength?: number },
): string[] {
  const tokens = splitOutsideParens(input, delimiterRe);
  if (tokens.length <= 1) return [input];

  const minLen = options?.requireMinSideLength ?? 1;
  const result: string[] = [tokens[0].trim()];

  for (let i = 1; i < tokens.length; i += 2) {
    const delim = tokens[i];
    const nextPart = (tokens[i + 1] ?? '').trim();
    const currentLeft = result[result.length - 1] ?? '';

    if (!nextPart) continue;

    const tooShort =
      currentLeft.replace(/\./g, '').length < minLen ||
      nextPart.replace(/\./g, '').length < minLen;

    if (
      tooShort ||
      isNonSplitRightModifier(currentLeft, nextPart) ||
      isSingleFixedPhrase(`${currentLeft} ${delim.trim()} ${nextPart}`)
    ) {
      result[result.length - 1] = `${currentLeft}${delim}${nextPart}`.replace(
        /\s+/g,
        ' ',
      );
    } else {
      result.push(nextPart);
    }
  }

  return result.filter(Boolean);
}

function splitOnUnprotectedSlash(segment: string): string[] {
  if (!segment.includes('/')) return [segment];

  const placeholders: string[] = [];
  const masked = segment.replace(PROTECTED_SLASH_TOKEN_RE, (matched) => {
    const token = `__OPSLASH_${placeholders.length}__`;
    placeholders.push(matched);
    return token;
  });

  if (!masked.includes('/')) return [segment];

  const rawParts = splitTokensKeepingModifiers(masked, /\s*\/\s*/, {
    requireMinSideLength: 2,
  });

  const unmask = (text: string) =>
    text.replace(/__OPSLASH_(\d+)__/g, (_, idx) => placeholders[Number(idx)] ?? '');

  return rawParts.map((p) => unmask(p).trim()).filter(Boolean);
}

function canonicalizeOperationPiece(rawPiece: string): ParsedOperationComponent | null {
  const cleaned = rawPiece.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const strippedLower = cleaned
    .toLowerCase()
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // C/S (Cesarean section)
  if (/^(?:c\/s|c-?s|c-?section|ca?esarean(?:\s+section)?)$/i.test(strippedLower)) {
    return { key: 'c/s', label: 'C/S' };
  }

  // TR (Tubal resection)
  if (/^(?:t\.?r\.?|tubal\s+resection)$/i.test(strippedLower)) {
    return { key: 'tr', label: 'TR' };
  }

  // EGD
  if (
    /^(?:e\.?g\.?d|esophagogastroduodenoscopy|gastroscopy)$/i.test(strippedLower)
  ) {
    return { key: 'egd', label: 'EGD' };
  }

  // Colonoscope / Colono / Colonoscopy -> unified key 'colonoscope'
  if (
    /^(?:colono|colonoscope|colonoscopy|colonoscpy|colonoscop)$/i.test(
      strippedLower,
    )
  ) {
    let display = cleaned;
    if (strippedLower === 'colonoscope' || strippedLower === 'colonoscop' || strippedLower === 'colonoscpy') {
      display = 'Colonoscope';
    } else if (strippedLower === 'colonoscopy') {
      display = 'Colonoscopy';
    } else if (strippedLower === 'colono') {
      display = cleaned === 'colono' ? 'Colono' : cleaned;
    }
    return { key: 'colonoscope', label: display };
  }

  // I&D
  if (/^(?:i\s*&\s*d|incision\s+(?:and|&)\s+drainage)$/i.test(strippedLower)) {
    return { key: 'i&d', label: 'I&D' };
  }

  // D&C
  if (/^(?:d\s*&\s*c|dilat?ation\s+(?:and|&)\s+curettage)$/i.test(strippedLower)) {
    return { key: 'd&c', label: 'D&C' };
  }

  // Normalize minor spacing/dot variations (e.g. "Rt.Salpingectomy" vs "Rt. Salpingectomy", "Lap. cholecystectomy" vs "Lap cholecystectomy")
  const normKey = cleaned
    .toLowerCase()
    .replace(/\b(rt|lt|bilat)\.\s*/gi, '$1. ')
    .replace(/\b(lap)\.\s*/gi, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();

  // Ensure lowercase first English word looks clean if all lowercase
  const formattedLabel =
    cleaned === cleaned.toLowerCase() && /^[a-z]/.test(cleaned)
      ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
      : cleaned;

  return {
    key: normKey,
    label: formattedLabel,
  };
}

/**
 * Extracts individual surgical procedures from a record's `operation` text.
 * Examples:
 * - "C/S c TR" -> [C/S, TR]
 * - "EGD c colonoscope" -> [EGD, Colonoscope]
 * - "EGD + Colonoscope" -> [EGD, Colonoscope]
 * - "colono" -> [key: colonoscope] (counted together with Colonoscope)
 * - "ORIF c PFNA" -> [ORIF c PFNA] (hardware modifier stays intact)
 */
export function extractOperationComponents(
  rawOperation: string | undefined | null,
): ParsedOperationComponent[] {
  const rawLines = splitOperationLines(rawOperation).map((line) =>
    line.replace(/\s+/g, ' '),
  );
  if (rawLines.length === 0) return [];

  // 1. Primary explicit multi-operation delimiters: newline, "+", ",", ";"
  // Avoid regex lookbehind (?<!...) which throws SyntaxError on iOS/iPadOS Safari < 16.4
  const primaryChunks = rawLines.flatMap((line) => {
    const chunks: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '(') {
        depth += 1;
        continue;
      }
      if (ch === ')' && depth > 0) {
        depth -= 1;
        continue;
      }
      if (depth !== 0) continue;

      const isCommaSeparator =
        ch === ',' &&
        !(
          i > 0 &&
          i + 1 < line.length &&
          line[i - 1] >= '0' &&
          line[i - 1] <= '9' &&
          line[i + 1] >= '0' &&
          line[i + 1] <= '9'
        );

      if (ch === '+' || ch === ';' || isCommaSeparator) {
        const piece = line.slice(start, i).trim();
        if (piece) chunks.push(piece);
        start = i + 1;
      }
    }
    const tail = line.slice(start).trim();
    if (tail) chunks.push(tail);
    return chunks;
  });

  // 2. Secondary connectors: "c", "c̄", "with", "w/", "and", "&", "/"
  const splitPieces: string[] = [];

  for (const chunk of primaryChunks) {
    if (isSingleFixedPhrase(chunk)) {
      splitPieces.push(chunk);
      continue;
    }

    // 2a. Split on "c", "c̄", "c.", "c/", "with", "w/" (checking modifier preservation)
    const afterWith = splitTokensKeepingModifiers(
      chunk,
      /\s+(?:c̄|c\.?|c\/|with|w\/)\s+/i,
    );

    for (const partA of afterWith) {
      if (isSingleFixedPhrase(partA)) {
        splitPieces.push(partA);
        continue;
      }

      // 2b. Split on spaced "and" / "&" (so "I&D" without spaces is untouched, and "I & D" is protected by minLen=2)
      const afterAnd = splitTokensKeepingModifiers(partA, /\s+(?:and|&)\s+/i, {
        requireMinSideLength: 2,
      });

      for (const partB of afterAnd) {
        if (isSingleFixedPhrase(partB)) {
          splitPieces.push(partB);
          continue;
        }

        // 2c. Split on unprotected slashes like "EGD/Colonoscope" or "C/S / TR"
        const afterSlash = splitOnUnprotectedSlash(partB);
        splitPieces.push(...afterSlash);
      }
    }
  }

  // 3. Canonicalize & deduplicate within a single patient record
  const seenKeys = new Set<string>();
  const results: ParsedOperationComponent[] = [];

  for (const piece of splitPieces) {
    const parsed = canonicalizeOperationPiece(piece);
    if (!parsed) continue;
    if (seenKeys.has(parsed.key)) continue;
    seenKeys.add(parsed.key);
    results.push(parsed);
  }

  return results;
}

/**
 * Picks the best display label from label frequency counts,
 * gently preferring full/standard names (e.g. "Colonoscope") on ties.
 */
export function pickPreferredOperationLabel(
  labelCounts: Map<string, number>,
  fallbackKey: string,
): string {
  if (labelCounts.size === 0) return fallbackKey;
  let bestLabel = fallbackKey;
  let bestCount = -1;
  labelCounts.forEach((cnt, lbl) => {
    if (
      cnt > bestCount ||
      (cnt === bestCount && lbl.length > bestLabel.length)
    ) {
      bestCount = cnt;
      bestLabel = lbl;
    }
  });
  return bestLabel;
}
