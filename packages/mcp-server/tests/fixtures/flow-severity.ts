/**
 * The three cases of cognium-mcp#162: a taint flow the CLI reports lower than
 * its sink type's severity because of a tag the engine puts on it.
 *
 *   react19  a JSX `href` from the query string in a project on React 19
 *            (`react-19:javascript-url-blocked`): low;
 *   argv     request data in the argument array of a named program, no shell
 *            (`argv-no-shell:argument-injection`): medium, not critical;
 *   library  a JEXL expression built from request data
 *            (`library-api-surface:caller-responsibility`): medium, not critical.
 *
 * Each subject is written to its own directory under `root`.
 */

import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export interface FlowSeverityCase {
  name: 'react19' | 'argv' | 'library';
  /** The file that holds the flow, relative to the subject's directory. */
  file: string;
  sinkType: string;
  sinkLine: number;
  tag: string;
  /** The severity the CLI reports for the flow. */
  expected: 'low' | 'medium';
  /** The sink type's own severity, which the flow had before the tag was applied. */
  ruleSeverity: 'medium' | 'critical';
}

export const FLOW_SEVERITY_CASES: FlowSeverityCase[] = [
  {
    name: 'react19', file: 'src/Link.jsx', sinkType: 'xss', sinkLine: 3,
    tag: 'react-19:javascript-url-blocked', expected: 'low', ruleSeverity: 'medium',
  },
  {
    name: 'argv', file: 'src/tags.ts', sinkType: 'command_injection', sinkLine: 7,
    tag: 'argv-no-shell:argument-injection', expected: 'medium', ruleSeverity: 'critical',
  },
  {
    name: 'library', file: 'src/main/java/ex/Eval.java', sinkType: 'code_injection', sinkLine: 13,
    tag: 'library-api-surface:caller-responsibility', expected: 'medium', ruleSeverity: 'critical',
  },
];

const FILES: Record<FlowSeverityCase['name'], Record<string, string>> = {
  react19: {
    'package.json': reactPackageJson('^19.0.0'),
    'src/Link.jsx':
      `export function Link() {\n` +
      `  const next = new URLSearchParams(window.location.search).get('next');\n` +
      `  return <a href={next}>continue</a>;\n` +
      `}\n`,
  },
  argv: {
    'src/tags.ts':
      `import { spawn } from 'child_process';\n` +
      `import express from 'express';\n` +
      `const VCS = 'git';\n` +
      `const server = express();\n` +
      `server.get('/tags', (req, res) => {\n` +
      `  const branch = req.query.branch;\n` +
      `  spawn(VCS, ['tag', '--contains', branch]);\n` +
      `  res.json({ ok: true });\n` +
      `});\n`,
  },
  library: {
    'src/main/java/ex/Eval.java':
      `package ex;\n` +
      `\n` +
      `import javax.servlet.http.HttpServletRequest;\n` +
      `import org.apache.commons.jexl3.JexlBuilder;\n` +
      `import org.apache.commons.jexl3.JexlEngine;\n` +
      `import org.apache.commons.jexl3.JexlExpression;\n` +
      `import org.apache.commons.jexl3.MapContext;\n` +
      `\n` +
      `public class Eval {\n` +
      `    public Object run(HttpServletRequest req) {\n` +
      `        String q = req.getParameter("q");\n` +
      `        JexlEngine jexl = new JexlBuilder().create();\n` +
      `        JexlExpression e = jexl.createExpression(q);\n` +
      `        return e.evaluate(new MapContext());\n` +
      `    }\n` +
      `}\n`,
  },
};

/** A `package.json` declaring React and React DOM at `range`. */
export function reactPackageJson(range: string): string {
  return JSON.stringify({ name: 'link', private: true, dependencies: { react: range, 'react-dom': range } }, null, 2) + '\n';
}

/** Write each case's subject to `root/<name>` and return those directories by name. */
export function writeFlowSeveritySubjects(root: string): Record<FlowSeverityCase['name'], string> {
  const dirs = {} as Record<FlowSeverityCase['name'], string>;
  for (const [name, files] of Object.entries(FILES) as Array<[FlowSeverityCase['name'], Record<string, string>]>) {
    const dir = join(root, name);
    // A `.git` marker, so the manifest walk stops here as it would in a checkout.
    mkdirSync(join(dir, '.git'), { recursive: true });
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text, 'utf8');
    }
    dirs[name] = dir;
  }
  return dirs;
}
