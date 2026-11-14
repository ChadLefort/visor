import type { Database } from 'bun:sqlite';

import type {
  SqliteDatabase,
  SqliteExecutor,
  SqliteValue,
} from '@earendil-works/pi-durable/storage/sqlite';

import type { DatabaseAccess } from './access';

const executor = (database: Database, valid: () => void): SqliteExecutor => ({
  exec: async (sql) => {
    valid();
    database.exec(sql);
  },
  run: async (sql, ...params) => {
    valid();
    database.query(sql).run(...params);
  },
  runCounted: async (sql, ...params) => {
    valid();

    return database.query(sql).run(...params).changes;
  },
  get: async <T extends object>(sql: string, ...params: SqliteValue[]) => {
    valid();

    return database.query<T, SqliteValue[]>(sql).get(...params) ?? undefined;
  },
  all: async <T extends object>(sql: string, ...params: SqliteValue[]) => {
    valid();

    return database.query<T, SqliteValue[]>(sql).all(...params);
  },
});

const runTransaction = async <T>(
  database: Database,
  assertOpen: () => void,
  callback: (tx: SqliteExecutor) => Promise<T>,
) => {
  assertOpen();
  database.exec('BEGIN IMMEDIATE');
  let active = true;

  const tx = executor(database, () => {
    assertOpen();

    if (!active) throw new Error('SQLite transaction handle is no longer active.');
  });

  try {
    const result = await callback(tx);

    active = false;
    database.exec('COMMIT');

    return result;
  } catch (error) {
    active = false;

    try {
      database.exec('ROLLBACK');
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'SQLite transaction and rollback failed.', {
        cause: rollbackError,
      });
    }

    throw error;
  }
};

export const createSqliteFacade = (database: Database, access: DatabaseAccess): SqliteDatabase => {
  let closed = false;

  const assertOpen = () => {
    if (closed) throw new Error('SDK storage connection is closed.');
  };

  const direct = executor(database, assertOpen);

  return {
    exec: (sql) => access.run(() => direct.exec(sql)),
    run: (sql, ...params) => access.run(() => direct.run(sql, ...params)),
    runCounted: (sql, ...params) => access.run(() => direct.runCounted(sql, ...params)),
    get: <T extends object>(sql: string, ...params: SqliteValue[]) =>
      access.run(() => direct.get<T>(sql, ...params)),
    all: <T extends object>(sql: string, ...params: SqliteValue[]) =>
      access.run(() => direct.all<T>(sql, ...params)),
    transaction: <T>(callback: (tx: SqliteExecutor) => Promise<T>) =>
      access.run(() => runTransaction(database, assertOpen, callback)),
    // The store, not the SDK handle, owns the shared native connection and process lock.
    close: () =>
      access.run(() => {
        closed = true;
      }),
  };
};
