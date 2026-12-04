import '../loadEnv.ts';
import { getPool, loadDbConfigFromEnvOrFile } from './pool.ts';
import { seedPostgreSQL } from './seed.ts';

async function main() {
  const cfg = loadDbConfigFromEnvOrFile();
  if (!cfg) {
    console.error('Konfigurasi PostgreSQL tidak ditemukan.');
    process.exit(1);
  }
  const pool = getPool();
  if (!pool) {
    console.error('Pool PostgreSQL tidak tersedia.');
    process.exit(1);
  }
  const seeded = await seedPostgreSQL(pool);
  console.log(seeded ? 'Seed data berhasil dimasukkan.' : 'Database sudah memiliki data awal.');
  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed gagal:', err);
  process.exit(1);
});
