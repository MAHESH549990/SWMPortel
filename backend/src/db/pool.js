import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

export const pool = mysql.createPool({
  host: env.database.host,
  port: env.database.port,
  database: env.database.name,
  user: env.database.user,
  password: env.database.password,
  ssl: env.database.ssl,
  waitForConnections: true,
  connectionLimit: 8,
  maxIdle: 4,
  idleTimeout: 60_000,
  queueLimit: 40,
  enableKeepAlive: true,
  timezone: 'Z',
  decimalNumbers: false,
  charset: 'utf8mb4',
});

// mysql2's timezone controls wire conversion only. Queue this before the
// first statement on every physical session so TIMESTAMP defaults and the
// portal's UTC day bounds agree even when the DB host runs on IST.
pool.on('connection', connection => {
  connection.query("SET SESSION time_zone = '+00:00'", error => {
    if (error) connection.destroy();
  });
});

// TiDB may reject a prepared-statement execute packet with zero bound
// arguments. Route parameter-free reads through query(), while keeping every
// statement with values on execute() so user input remains parameter-bound.
const preparedExecute = pool.execute.bind(pool);
const plainQuery = pool.query.bind(pool);
pool.execute = createExecuteAdapter(preparedExecute, plainQuery);

export function createExecuteAdapter(execute, query) {
  return (sql, params, ...rest) => {
    if (params === undefined || (Array.isArray(params) && params.length === 0)) return query(sql, ...rest);
    return execute(sql, params, ...rest);
  };
}

export function executeWithOptionalParams(executor, sql, params = []) {
  return createExecuteAdapter(executor.execute.bind(executor), executor.query.bind(executor))(sql, params);
}

export function executeQuery(sql, params = []) {
  return executeWithOptionalParams(pool, sql, params);
}
