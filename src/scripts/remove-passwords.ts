import { pathToFileURL } from 'node:url';
import { connectDb, disconnectDb } from '../config/db.js';
import { User } from '../modules/user/user.model.js';

/**
 * One-off cleanup: unset legacy mirrored credential fields on every user.
 * Uses the native collection so Mongoose strict mode cannot drop the fields.
 * The `account` collection (canonical Better Auth credentials) is untouched.
 */
async function removePasswords(): Promise<void> {
  const result = await User.collection.updateMany(
    {},
    { $unset: { password: '', passwordText: '' } },
  );
  console.log(
    `Removed password/passwordText: matched=${result.matchedCount} modified=${result.modifiedCount}`,
  );
}

async function main(): Promise<void> {
  await connectDb();
  await removePasswords();
  await disconnectDb();
  process.exit(0);
}

const isRunDirectly =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
