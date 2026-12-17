import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

/**
 * Privacidade: extrato enviado (PDF/OFX) é lido em memória e descartado.
 * Nenhum upload pode ir para disco, nem temporariamente.
 */

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

/** Trecho de cada chamada `FileInterceptor(` / `FilesInterceptor(` até o parêntese que fecha. */
function interceptorCalls(code: string): string[] {
  const calls: string[] = [];
  const re = /\bFiles?Interceptor\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < code.length && depth > 0) {
      if (code[i] === '(') depth++;
      if (code[i] === ')') depth--;
      i++;
    }
    calls.push(code.slice(m.index, i));
  }
  return calls;
}

describe('uploads só em memória', () => {
  const files = sourceFiles(SRC).map((path) => ({
    path: relative(SRC, path),
    code: readFileSync(path, 'utf8'),
  }));

  it('acha os controllers com upload (o teste não está olhando para o lugar errado)', () => {
    expect(files.some((f) => interceptorCalls(f.code).length > 0)).toBe(true);
  });

  it('nenhum código usa diskStorage do multer', () => {
    const offenders = files.filter((f) => /\bdiskStorage\b/.test(f.code)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('nenhum FileInterceptor define dest ou storage', () => {
    const offenders = files.flatMap((f) =>
      interceptorCalls(f.code)
        .filter((call) => /\b(dest|storage)\s*:/.test(call))
        .map(() => f.path),
    );
    expect(offenders).toEqual([]);
  });

  it('quem recebe upload não grava arquivo', () => {
    const offenders = files
      .filter((f) => f.code.includes('@nestjs/platform-express'))
      .filter((f) => /\b(writeFile|writeFileSync|createWriteStream)\b/.test(f.code))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });
});
