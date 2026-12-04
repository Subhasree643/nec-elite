import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env';

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      waitForConnections: true,
      connectionLimit: env.DB_POOL_LIMIT,
      queueLimit: 0,
      timezone: 'Z',
      dateStrings: false,
      decimalNumbers: true,
      multipleStatements: false,
      allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
    } as mysql.PoolOptions);
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export type DbExecutor = Pool | PoolConnection;

/**
 * Executes a callback inside an ACID MySQL InnoDB transaction.
 * Automatically commits on success and rolls back on any thrown error.
 */
export async function withTransaction<T>(
  work: (conn: PoolConnection) => Promise<T>,
  isolationLevel: 'READ COMMITTED' | 'REPEATABLE READ' = 'REPEATABLE READ',
): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`);
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch {
      // Preserve original error if rollback itself fails
    }
    throw error;
  } finally {
    conn.release();
  }
}

export async function queryRows<T extends RowDataPacket>(
  executor: DbExecutor,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const [rows] = await executor.query<T[]>(sql, params as never);
  return rows;
}

export async function executeStatement(
  executor: DbExecutor,
  sql: string,
  params: unknown[] = [],
): Promise<ResultSetHeader> {
  const [result] = await executor.execute<ResultSetHeader>(sql, params as never);
  return result;
}
