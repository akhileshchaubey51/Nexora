import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  await prisma.$connect();
  console.log('NEXORA database verified (no demo data seeded).');
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Seed check failed:', err);
  process.exit(1);
});
