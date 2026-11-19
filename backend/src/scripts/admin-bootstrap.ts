import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { assertPasswordAcceptable, hashPassword } from '../lib/password.js';
import { disconnectPrisma, getPrisma } from '../lib/prisma.js';
import { AuditAction, writeAudit } from '../modules/audit/audit.service.js';
import { loginIdSchema, nameSchema, normalizeLoginId } from '../modules/users/users.schemas.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

/**
 * D-03: One-time server command run by the developer before handover.
 * Refuses to run if any ADMIN already exists.
 * Never prints or logs the password.
 */
async function main() {
  const prisma = getPrisma();
  try {
    const existingCount = await prisma.user.count({ where: { role: 'ADMIN' } });
    if (existingCount > 0) {
      console.error('Refused: an ADMIN account already exists. Use "npm run admin:recover" if recovery is needed.');
      process.exitCode = 1;
      return;
    }

    let loginIdRaw = getArg('--login') ?? process.env.BOOTSTRAP_ADMIN_LOGIN;
    let nameRaw = getArg('--name') ?? process.env.BOOTSTRAP_ADMIN_NAME;
    let password = getArg('--password') ?? process.env.BOOTSTRAP_ADMIN_PASSWORD;

    if (!loginIdRaw || !nameRaw || !password) {
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        if (!loginIdRaw) loginIdRaw = (await rl.question('Admin login ID (username): ')).trim();
        if (!nameRaw) nameRaw = (await rl.question('Admin full name: ')).trim();
        if (!password) {
          const p1 = await rl.question('Initial password: ');
          const p2 = await rl.question('Confirm initial password: ');
          if (p1 !== p2) {
            console.error('Error: passwords do not match.');
            process.exitCode = 1;
            return;
          }
          password = p1;
        }
      } finally {
        rl.close();
      }
    }

    const loginId = loginIdSchema.parse(loginIdRaw);
    const name = nameSchema.parse(nameRaw);
    assertPasswordAcceptable(password, loginId);

    const passwordHash = await hashPassword(password);

    const admin = await prisma.$transaction(async (tx) => {
      const countInside = await tx.user.count({ where: { role: 'ADMIN' } });
      if (countInside > 0) {
        throw new Error('ADMIN_ALREADY_EXISTS');
      }
      const created = await tx.user.create({
        data: {
          role: 'ADMIN',
          status: 'ACTIVE',
          loginId,
          loginIdNormalized: normalizeLoginId(loginId),
          name,
          passwordHash,
          mustChangePassword: true,
        },
      });
      await writeAudit(
        {
          actor: { type: 'SYSTEM_CLI', loginId: 'cli:admin-bootstrap' },
          action: AuditAction.ADMIN_BOOTSTRAPPED,
          entityType: 'User',
          entityId: created.id,
          after: { loginId: created.loginId, role: created.role, status: created.status },
        },
        tx,
      );
      return created;
    });

    console.log(`First admin created: id=${admin.id}, loginId=${admin.loginId} (mustChangePassword=true)`);
  } catch (err) {
    if (err instanceof Error && err.message === 'ADMIN_ALREADY_EXISTS') {
      console.error('Refused: an ADMIN account already exists.');
    } else {
      console.error(err instanceof Error ? err.message : 'Bootstrap failed.');
    }
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
}

await main();
