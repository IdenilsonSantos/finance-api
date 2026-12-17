import { seedCategoryRules } from './seed-category-rules';
import { seedAdmin } from './seed-admin';
import { baseline } from './baseline';

/** Banco falso do Drizzle: conta linhas de categoryRule e guarda os inserts. */
function fakeDb(opts: { ruleCount?: number; admin?: unknown } = {}) {
  const inserted: unknown[][] = [];
  return {
    inserted,
    select: () => ({ from: () => Promise.resolve([{ n: opts.ruleCount ?? 0 }]) }),
    insert: () => ({
      values: (rows: unknown) => {
        inserted.push(Array.isArray(rows) ? rows : [rows]);
        return Promise.resolve();
      },
    }),
    query: { adminUser: { findFirst: () => Promise.resolve(opts.admin) } },
  };
}

describe('seedCategoryRules', () => {
  it('insere as regras quando a tabela está vazia', async () => {
    const db = fakeDb({ ruleCount: 0 });
    const n = await seedCategoryRules(db as any);
    expect(n).toBeGreaterThan(0);
    expect(db.inserted[0]).toHaveLength(n);
  });

  it('não insere nada quando já existem regras (API reiniciando)', async () => {
    const db = fakeDb({ ruleCount: 120 });
    expect(await seedCategoryRules(db as any)).toBe(0);
    expect(db.inserted).toHaveLength(0);
  });
});

describe('seedAdmin', () => {
  it('pula sem ADMIN_EMAIL e ADMIN_PASSWORD', async () => {
    const db = fakeDb();
    expect(await seedAdmin(db as any, {})).toBe('skipped');
    expect(db.inserted).toHaveLength(0);
  });

  it('não recria um admin que já existe', async () => {
    const db = fakeDb({ admin: { id: 'a' } });
    expect(await seedAdmin(db as any, { ADMIN_EMAIL: 'a@a.com', ADMIN_PASSWORD: 'x' })).toBe('exists');
    expect(db.inserted).toHaveLength(0);
  });

  it('cria o admin com a senha em hash', async () => {
    const db = fakeDb();
    expect(await seedAdmin(db as any, { ADMIN_EMAIL: 'a@a.com', ADMIN_PASSWORD: 'x' })).toBe('created');
    const row = db.inserted[0][0] as { email: string; password: string };
    expect(row.email).toBe('a@a.com');
    expect(row.password).not.toBe('x');
  });
});

/** Cliente pg falso: responde pelas palavras-chave do SQL. */
function fakePg(state: { hasUserTable: boolean; recorded: boolean }) {
  const executed: string[] = [];
  return {
    executed,
    query: (text: string) => {
      executed.push(text);
      if (text.includes('to_regclass')) {
        return Promise.resolve({ rows: [{ t: state.hasUserTable ? 'user' : null }] });
      }
      if (text.startsWith('select 1 from drizzle.__drizzle_migrations')) {
        return Promise.resolve({ rows: state.recorded ? [{}] : [] });
      }
      if (text.startsWith('insert into drizzle.__drizzle_migrations')) state.recorded = true;
      return Promise.resolve({ rows: [] });
    },
  };
}

describe('baseline', () => {
  it('banco vazio: não marca nada, as migrações criam tudo', async () => {
    const pg = fakePg({ hasUserTable: false, recorded: false });
    expect(await baseline(pg as any)).toBe('not-needed');
    expect(pg.executed.some((s) => s.startsWith('insert'))).toBe(false);
  });

  it('banco criado por push: marca a migração base como aplicada', async () => {
    const pg = fakePg({ hasUserTable: true, recorded: false });
    expect(await baseline(pg as any)).toBe('marked');
  });

  it('rodar de novo não faz nada', async () => {
    const state = { hasUserTable: true, recorded: false };
    await baseline(fakePg(state) as any);
    expect(await baseline(fakePg(state) as any)).toBe('already');
  });
});
