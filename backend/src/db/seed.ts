import bcrypt from 'bcryptjs';
import { ROLES, USER_STATUS } from '@nec-elite/constants';
import { env } from '../config/env';
import { closePool, withTransaction } from './pool';
import { runMigrations } from './migrate';

const DEFAULT_TOPICS = [
  { slug: 'arrays-hashing', name: 'Arrays & Hashing', description: 'Frequency maps, prefix sums, and array manipulation' },
  { slug: 'two-pointers-sliding-window', name: 'Two Pointers & Sliding Window', description: 'Subarray and window optimization techniques' },
  { slug: 'trees-graphs', name: 'Trees & Graphs', description: 'BFS, DFS, shortest paths, and topological sorting' },
  { slug: 'dynamic-programming', name: 'Dynamic Programming', description: 'Memoization, tabulation, and state transitions' },
];

const DEFAULT_BADGES = [
  { code: 'FIRST_SOLVE', name: 'First Blood', description: 'Solved your first coding problem' },
  { code: 'STREAK_7', name: '7-Day Consistency', description: 'Maintained a 7-day learning streak' },
  { code: 'CONTEST_FINISHER', name: 'Contest Finisher', description: 'Completed a weekly coding contest' },
  { code: 'HARD_CRUSHER', name: 'Hard Problem Crusher', description: 'Solved a Hard difficulty contest problem' },
];

export async function runSeed(): Promise<void> {
  await runMigrations();

  await withTransaction(async (conn) => {
    const passwordHash = await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 12);

    await conn.execute(
      `INSERT INTO users (email, password_hash, full_name, role, status)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE full_name = VALUES(full_name)`,
      [env.SEED_ADMIN_EMAIL, passwordHash, 'NEC Platform Admin', ROLES.ADMIN, USER_STATUS.ACTIVE],
    );

    for (const topic of DEFAULT_TOPICS) {
      await conn.execute(
        `INSERT INTO topics (slug, name, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
        [topic.slug, topic.name, topic.description],
      );
    }

    for (const badge of DEFAULT_BADGES) {
      await conn.execute(
        `INSERT INTO badges (code, name, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
        [badge.code, badge.name, badge.description],
      );
    }
  });
}

if (require.main === module) {
  runSeed()
    .then(() => console.log('Seed completed successfully.'))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
