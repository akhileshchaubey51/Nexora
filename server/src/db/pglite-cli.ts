import { spawn } from 'node:child_process';
import { closeDatabase, startLocalPglite } from './client.js';
import { env } from '../config/env.js';

function runAsync(command: string, args: string[], envVars: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: true,
      env: envVars,
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command ${command} ${args.join(' ')} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

async function run() {
  const mode = process.argv[2] || 'push';

  let url = env.databaseUrl;
  if (env.usePglite) {
    url = await startLocalPglite({ port: 5439 });
  }

  const childEnv = { ...process.env, DATABASE_URL: url };

  try {
    if (mode === 'push') {
      await runAsync('npx', ['prisma', 'db', 'push', '--skip-generate'], childEnv);
    } else if (mode === 'migrate') {
      await runAsync('npx', ['prisma', 'migrate', 'dev', '--skip-generate'], childEnv);
    } else if (mode === 'seed') {
      await runAsync('npx', ['tsx', 'prisma/seed.ts'], childEnv);
    }
  } finally {
    await closeDatabase();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
