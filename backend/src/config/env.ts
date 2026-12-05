import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4100),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:8081'),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3307),
  DB_USER: z.string().default('nec_elite'),
  DB_PASSWORD: z.string().default('nec_elite_dev_password'),
  DB_NAME: z.string().default('nec_elite_db'),
  DB_POOL_LIMIT: z.coerce.number().int().min(2).max(100).default(20),
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_replace_in_production_12345'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_replace_in_production_12345'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  JUDGE0_BASE_URL: z.string().default('http://127.0.0.1:2358'),
  JUDGE0_API_KEY: z.string().optional().default(''),
  JUDGE0_USE_MOCK: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  AI_PROVIDER: z.enum(['gemini', 'openai', 'deterministic']).default('deterministic'),
  AI_API_KEY: z.string().optional().default(''),
  AI_MODEL: z.string().default('gemini-2.5-flash'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('NEC Elite Platform <no-reply@nec.edu.in>'),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@nec.edu.in'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('Admin@123456'),
  TEST_STUDENT_INITIAL_PASSWORD: z.string().min(6).optional(),
});

export const env = envSchema.parse(process.env);
