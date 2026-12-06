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
