import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { assertPasswordAcceptable, hashPassword } from '../lib/password.js';
import { disconnectPrisma, getPrisma } from '../lib/prisma.js';
import { AuditAction, writeAudit } from '../modules/audit/audit.service.js';
import { normalizeLoginId } from '../modules/users/users.schemas.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const hasFlag = (flag: string) => process.argv.includes(flag);

/**
 * D-02: Server-side recovery command run by the developer if the main admin loses their password.
 * Works ONLY on ADMIN accounts. Sets mustChangePassword=true, revokes all active sessions, and writes an audit row.
 */
async function main() {
  const prisma = getPrisma();
  try {
    const loginIdRaw = getArg('--login') ?? process.env.RECOVER_ADMIN_LOGIN;
    if (!loginIdRaw) {
      console.error('Usage: npm run admin:recover -- --login <admin-username> [--password <new-password>] [--reactivate]');
      process.exitCode = 1;
      return;
    }

    const target = await prisma.user.findUnique({
      where: { loginIdNormalized: normalizeLoginId(loginIdRaw) },
    });
    if (!target) {
      console.error(`Error: no user found with loginId "${loginIdRaw}".`);
      process.exitCode = 1;
      return;
    }
    if (target.role !== 'ADMIN') {
      console.error('Refused: admin:recover can only be used on ADMIN accounts.');
      process.exitCode = 1;
      return;
    }

    let password = getArg('--password') ?? process.env.RECOVER_ADMIN_PASSWORD;
    if (!password) {
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        const p1 = await rl.question(`New temporary password for ${target.loginId}: `);
        const p2 = await rl.question('Confirm temporary password: ');
        if (p1 !== p2) {
          console.error('Error: passwords do not match.');
          process.exitCode = 1;
          return;
        }
        password = p1;
      } finally {
        rl.close();
      }
    }

    assertPasswordAcceptable(password, target.loginId);
    const passwordHash = await hashPassword(password);
    const reactivate = hasFlag('--reactivate');
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          passwordHash,
          mustChangePassword: true,
          passwordChangedAt: now,
          ...(reactivate ? { status: 'ACTIVE', archivedAt: null } : {}),
        },
      });
      const revoked = await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'ADMIN_RECOVERY' },
      });
      await writeAudit(
        {
          actor: { type: 'SYSTEM_CLI', loginId: 'cli:admin-recover' },
          action: AuditAction.ADMIN_RECOVERY_CLI,
          entityType: 'User',
          entityId: target.id,
          after: {
            targetLoginId: target.loginId,
            sessionsRevoked: revoked.count,
            reactivated: reactivate,
          },
        },
        tx,
      );
    });

    console.log(`Admin recovered: loginId=${target.loginId} (mustChangePassword=true, all sessions revoked)`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Recovery failed.');
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
}

await main();
