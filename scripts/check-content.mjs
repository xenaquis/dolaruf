/**
 * check-content.mjs — Zero-dependency content checker for Phase 8 (Contenido).
 *
 * Reads target public/*.html files, counts visible body words, and asserts
 * the presence of required content blocks:
 *   - FAQ <details> count
 *   - Numeric example marker (Fórmula: OR <ul> containing ×)
 *   - <meta name="robots" content="noindex"> (CONTENT-04)
 *   - Temporal prose element IDs: {ind}-prose-valor / {ind}-prose-fecha (CONTENT-03)
 *   - Visible word count >= threshold
 *
 * Usage:
 *   node scripts/check-content.mjs            # run all checks
 *   node scripts/check-content.mjs arriendo   # single page by key
 *   node scripts/check-content.mjs --temporal # only CONTENT-03 prose-id checks
 *   node scripts/check-content.mjs --noindex  # only CONTENT-04 noindex checks
 *
 * Exit 0 if all selected checks pass, 1 if any fail.
 *
 * Built-ins only — NO npm packages (CLAUDE.md: CERO node_modules).
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Count approximate visible words in raw HTML.
 * Strips <script>, <style>, and all other tags, then counts whitespace tokens.
 */
function visibleWords(html) {
  // Remove script blocks (including content)
  let text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  // Remove style blocks (including content)
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  // Remove all remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#[0-9]+;/g, ' ')
    .replace(/&[a-z]+;/gi, ' ');
  // Collapse whitespace
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return 0;
  return text.split(' ').filter(t => t.length > 0).length;
}

/** Count occurrences of a regex in a string. */
function countMatches(html, re) {
  return (html.match(re) || []).length;
}

/** Read a file, returning null if it doesn't exist. */
function readPage(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (_) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// MANIFEST
// ---------------------------------------------------------------------------
// Each entry: { file, checks: [ { name, fn } ] }
// fn(html) returns { pass: bool, observed: string }

const MANIFEST = {

  // ---- CONTENT-01 -----------------------------------------------------------
  arriendo: {
    file: 'arriendo.html',
    checks: [
      {
        name: 'word-count >= 800',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 800, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 4',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 4, observed: `${n} <details>` };
        }
      },
      {
        name: 'numeric-example (Formula: or ul with ×)',
        fn(html) {
          const hasFormula = /F[oó]rmula\s*:/i.test(html);
          const hasUlMult = /<ul[\s\S]*?×[\s\S]*?<\/ul>/i.test(html);
          return {
            pass: hasFormula || hasUlMult,
            observed: hasFormula ? 'Fórmula: found' : hasUlMult ? '<ul>×</ul> found' : 'not found'
          };
        }
      },
      {
        name: 'ipc-table (table after H1)',
        fn(html) {
          // Check for a <table> element anywhere in the page body
          const hasTable = /<table[\s>]/i.test(html);
          return { pass: hasTable, observed: hasTable ? '<table> found' : 'no <table>' };
        }
      }
    ]
  },

  // ---- CONTENT-02 -----------------------------------------------------------
  hipotecas: {
    file: 'hipotecas.html',
    checks: [
      {
        name: 'word-count >= 600',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 600, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      },
      {
        name: 'numeric-example (Formula: or ul with ×)',
        fn(html) {
          const hasFormula = /F[oó]rmula\s*:/i.test(html);
          const hasUlMult = /<ul[\s\S]*?×[\s\S]*?<\/ul>/i.test(html);
          return {
            pass: hasFormula || hasUlMult,
            observed: hasFormula ? 'Fórmula: found' : hasUlMult ? '<ul>×</ul> found' : 'not found'
          };
        }
      }
    ]
  },

  utm: {
    file: 'utm.html',
    checks: [
      {
        name: 'word-count >= 600',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 600, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      },
      {
        name: 'numeric-example (Formula: or ul with ×)',
        fn(html) {
          const hasFormula = /F[oó]rmula\s*:/i.test(html);
          const hasUlMult = /<ul[\s\S]*?×[\s\S]*?<\/ul>/i.test(html);
          return {
            pass: hasFormula || hasUlMult,
            observed: hasFormula ? 'Fórmula: found' : hasUlMult ? '<ul>×</ul> found' : 'not found'
          };
        }
      }
    ]
  },

  calculadora: {
    file: 'calculadora.html',
    checks: [
      {
        name: 'word-count >= 600',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 600, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      },
      {
        name: 'numeric-example (Formula: or ul with ×)',
        fn(html) {
          const hasFormula = /F[oó]rmula\s*:/i.test(html);
          const hasUlMult = /<ul[\s\S]*?×[\s\S]*?<\/ul>/i.test(html);
          return {
            pass: hasFormula || hasUlMult,
            observed: hasFormula ? 'Fórmula: found' : hasUlMult ? '<ul>×</ul> found' : 'not found'
          };
        }
      }
    ]
  },

  euro: {
    file: 'euro.html',
    checks: [
      {
        name: 'word-count >= 600',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 600, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      },
      {
        name: 'numeric-example (Formula: or ul with ×)',
        fn(html) {
          const hasFormula = /F[oó]rmula\s*:/i.test(html);
          const hasUlMult = /<ul[\s\S]*?×[\s\S]*?<\/ul>/i.test(html);
          return {
            pass: hasFormula || hasUlMult,
            observed: hasFormula ? 'Fórmula: found' : hasUlMult ? '<ul>×</ul> found' : 'not found'
          };
        }
      },
      // CONTENT-03: also a temporal page
      {
        name: 'temporal-prose: euro-prose-valor id',
        fn(html) {
          const has = /id\s*=\s*["']euro-prose-valor["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      },
      {
        name: 'temporal-prose: euro-prose-fecha id',
        fn(html) {
          const has = /id\s*=\s*["']euro-prose-fecha["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      }
    ]
  },

  // ---- CONTENT-03 -----------------------------------------------------------
  dolar: {
    file: 'dolar.html',
    checks: [
      {
        name: 'temporal-prose: dolar-prose-valor id',
        fn(html) {
          const has = /id\s*=\s*["']dolar-prose-valor["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      },
      {
        name: 'temporal-prose: dolar-prose-fecha id',
        fn(html) {
          const has = /id\s*=\s*["']dolar-prose-fecha["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      }
    ]
  },

  uf: {
    file: 'uf.html',
    checks: [
      {
        name: 'temporal-prose: uf-prose-valor id',
        fn(html) {
          const has = /id\s*=\s*["']uf-prose-valor["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      },
      {
        name: 'temporal-prose: uf-prose-fecha id',
        fn(html) {
          const has = /id\s*=\s*["']uf-prose-fecha["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      }
    ]
  },

  ipc: {
    file: 'ipc.html',
    checks: [
      {
        name: 'temporal-prose: ipc-prose-valor id',
        fn(html) {
          const has = /id\s*=\s*["']ipc-prose-valor["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      },
      {
        name: 'temporal-prose: ipc-prose-fecha id',
        fn(html) {
          const has = /id\s*=\s*["']ipc-prose-fecha["']/i.test(html);
          return { pass: has, observed: has ? 'found' : 'missing' };
        }
      }
    ]
  },

  // ---- CONTENT-04 noindex ---------------------------------------------------
  'uf-2024': {
    file: 'uf-2024.html',
    checks: [
      {
        name: 'noindex meta present',
        fn(html) {
          const has = /<meta\s[^>]*name\s*=\s*["']robots["'][^>]*content\s*=\s*["']noindex/i.test(html)
                   || /<meta\s[^>]*content\s*=\s*["']noindex[^"']*["'][^>]*name\s*=\s*["']robots["']/i.test(html);
          return { pass: has, observed: has ? 'noindex found' : 'noindex missing' };
        }
      }
    ]
  },

  'uf-2025': {
    file: 'uf-2025.html',
    checks: [
      {
        name: 'noindex meta present',
        fn(html) {
          const has = /<meta\s[^>]*name\s*=\s*["']robots["'][^>]*content\s*=\s*["']noindex/i.test(html)
                   || /<meta\s[^>]*content\s*=\s*["']noindex[^"']*["'][^>]*name\s*=\s*["']robots["']/i.test(html);
          return { pass: has, observed: has ? 'noindex found' : 'noindex missing' };
        }
      }
    ]
  },

  'utm-2024': {
    file: 'utm-2024.html',
    checks: [
      {
        name: 'noindex meta present',
        fn(html) {
          const has = /<meta\s[^>]*name\s*=\s*["']robots["'][^>]*content\s*=\s*["']noindex/i.test(html)
                   || /<meta\s[^>]*content\s*=\s*["']noindex[^"']*["'][^>]*name\s*=\s*["']robots["']/i.test(html);
          return { pass: has, observed: has ? 'noindex found' : 'noindex missing' };
        }
      }
    ]
  },

  'utm-2025': {
    file: 'utm-2025.html',
    checks: [
      {
        name: 'noindex meta present',
        fn(html) {
          const has = /<meta\s[^>]*name\s*=\s*["']robots["'][^>]*content\s*=\s*["']noindex/i.test(html)
                   || /<meta\s[^>]*content\s*=\s*["']noindex[^"']*["'][^>]*name\s*=\s*["']robots["']/i.test(html);
          return { pass: has, observed: has ? 'noindex found' : 'noindex missing' };
        }
      }
    ]
  },

  // ---- CONTENT-04 enrich (dolar historical) --------------------------------
  'dolar-2024': {
    file: 'dolar-2024.html',
    checks: [
      {
        name: 'word-count >= 250',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 250, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      }
    ]
  },

  'dolar-2025': {
    file: 'dolar-2025.html',
    checks: [
      {
        name: 'word-count >= 250',
        fn(html) {
          const n = visibleWords(html);
          return { pass: n >= 250, observed: `${n} words` };
        }
      },
      {
        name: 'details-count >= 2',
        fn(html) {
          const n = countMatches(html, /<details[\s>]/gi);
          return { pass: n >= 2, observed: `${n} <details>` };
        }
      }
    ]
  }
};

// ---------------------------------------------------------------------------
// Selector helpers
// ---------------------------------------------------------------------------

const TEMPORAL_KEYS = ['dolar', 'uf', 'euro', 'ipc'];
const NOINDEX_KEYS  = ['uf-2024', 'uf-2025', 'utm-2024', 'utm-2025'];

function getTemporalChecks(manifest) {
  // For temporal pages: only run checks whose name starts with 'temporal-prose:'
  const result = {};
  for (const key of TEMPORAL_KEYS) {
    if (!manifest[key]) continue;
    const temporalChecks = manifest[key].checks.filter(c => c.name.startsWith('temporal-prose:'));
    if (temporalChecks.length > 0) {
      result[key] = { file: manifest[key].file, checks: temporalChecks };
    }
  }
  return result;
}

function getNoindexChecks(manifest) {
  const result = {};
  for (const key of NOINDEX_KEYS) {
    if (manifest[key]) result[key] = manifest[key];
  }
  return result;
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

function runChecks(selectedManifest) {
  let anyFail = false;
  const rows = [];

  for (const [key, entry] of Object.entries(selectedManifest)) {
    const filePath = resolve(PUBLIC_DIR, entry.file);
    const html = readPage(filePath);

    if (html === null) {
      for (const check of entry.checks) {
        rows.push({ status: 'FAIL', key, checkName: check.name, observed: 'FILE NOT FOUND' });
        anyFail = true;
      }
      continue;
    }

    for (const check of entry.checks) {
      let result;
      try {
        result = check.fn(html);
      } catch (err) {
        result = { pass: false, observed: `ERROR: ${err.message}` };
      }
      rows.push({
        status: result.pass ? 'PASS' : 'FAIL',
        key,
        checkName: check.name,
        observed: result.observed
      });
      if (!result.pass) anyFail = true;
    }
  }

  // Print results
  for (const row of rows) {
    console.log(`${row.status}  ${row.key}  [${row.checkName}]  ${row.observed}`);
  }

  const total = rows.length;
  const passed = rows.filter(r => r.status === 'PASS').length;
  const failed = total - passed;
  console.log('');
  console.log(`Results: ${passed}/${total} passed, ${failed} failed`);

  return anyFail;
}

// ---------------------------------------------------------------------------
// CLI arg parsing
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);

let selectedManifest;

if (args.includes('--temporal')) {
  selectedManifest = getTemporalChecks(MANIFEST);
} else if (args.includes('--noindex')) {
  selectedManifest = getNoindexChecks(MANIFEST);
} else if (args.length > 0 && !args[0].startsWith('--')) {
  const key = args[0];
  if (!MANIFEST[key]) {
    console.log(`FAIL  ${key}  [page-key]  Unknown page key. Valid keys: ${Object.keys(MANIFEST).join(', ')}`);
    process.exit(1);
  }
  selectedManifest = { [key]: MANIFEST[key] };
} else {
  // Run all
  selectedManifest = MANIFEST;
}

const hadFailures = runChecks(selectedManifest);
process.exit(hadFailures ? 1 : 0);
