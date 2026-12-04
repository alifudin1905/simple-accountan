import '../loadEnv.ts';
import { ensureDatabaseAndMigrate } from './migrate.ts';
import { loadDbConfigFromEnvOrFile } from './pool.ts';

async function main() {
  const cfg = loadDbConfigFromEnvOrFile();
  if (!cfg) {
    console.error('Konfigurasi PostgreSQL tidak ditemukan. Atur PGHOST, PGDATABASE, PGUSER di .env terlebih dahulu.');
    process.exit(1);
  }
  const result = await ensureDatabaseAndMigrate(cfg);
  console.log('Migrasi selesai:', JSON.stringify(result));
  process.exit(0);
}

main().catch((err) => {
  console.error('Migrasi gagal:', err);
  process.exit(1);
});
