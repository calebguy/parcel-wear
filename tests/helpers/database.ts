import { Database, type SQLQueryBindings } from 'bun:sqlite';

export async function migrateTestDatabase(sqlite: Database) {
  for (const name of [
    '0001_initial.sql',
    '0002_previews.sql',
    '0003_fourthwall_scheduler.sql',
    '0004_design_prints.sql',
    '0005_printed_orders.sql',
  ]) {
    sqlite.exec(await Bun.file(new URL(`../../migrations/${name}`, import.meta.url)).text());
  }
}

export function testDatabase(sqlite: Database): D1Database {
  function prepare(sql: string, args: SQLQueryBindings[] = []) {
    return {
      bind: (...values: SQLQueryBindings[]) => prepare(sql, values),
      first: async () => sqlite.query(sql).get(...args) ?? null,
      all: async () => execute(),
      run: async () => execute(),
      execute,
    };
    function execute() {
      return { success: true, results: sqlite.query(sql).all(...args), meta: {} };
    }
  }
  return {
    prepare,
    batch: async (statements: ReturnType<typeof prepare>[]) =>
      sqlite.transaction(() => statements.map((statement) => statement.execute()))(),
  } as unknown as D1Database;
}
