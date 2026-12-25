import { pathToFileURL } from 'node:url';
import { connectDb, disconnectDb } from '../config/db.js';
import { Listing } from '../modules/listing/listing.model.js';
import { SellerApplication } from '../modules/sellerApplication/sellerApplication.model.js';
import { User } from '../modules/user/user.model.js';

const dryRun = process.argv.includes('--dry-run');
const prefix = dryRun ? '[dry-run] ' : '';

/**
 * Repairs accounts left in the wrong role by the old onboarding/apply flows:
 * - seller + pending WITH an application  -> demote to user (form applicants stay buyers until approved)
 * - seller + pending WITHOUT application  -> registered with "Sell": keep seller role, create the pending application
 * - seller + rejected/none (legacy)       -> demote to user
 * - user + approved (legacy)              -> promote to seller
 * Demoted users also get active/pending listings hidden (status=rejected).
 * Pass --dry-run to only list the changes without writing anything.
 */
async function fixSellerRoles(): Promise<void> {
  const users = await User.find({}).select('_id email name role sellerStatus businessName businessDescription');
  let demoted = 0;
  let promoted = 0;
  let applicationsCreated = 0;
  let listingsHidden = 0;

  for (const user of users) {
    let demote = false;

    if (user.role === 'seller' && user.sellerStatus === 'pending') {
      const hasApplication = await SellerApplication.exists({ userId: user.id, deletedAt: { $exists: false } });
      if (hasApplication) {
        demote = true;
        console.log(`${prefix}demote ${user.email}: role seller -> user (pending application exists)`);
      } else {
        applicationsCreated += 1;
        console.log(`${prefix}keep seller ${user.email}: create pending application (Sell registration)`);
        if (!dryRun) {
          await SellerApplication.create({
            userId: user.id,
            businessName: user.businessName ?? user.name,
            ...(user.businessDescription ? { businessDescription: user.businessDescription } : {}),
            status: 'pending',
          });
        }
      }
    } else if (user.role === 'seller' && user.sellerStatus !== 'approved') {
      demote = true;
      console.log(`${prefix}demote ${user.email}: role seller -> user (sellerStatus=${user.sellerStatus})`);
    } else if (user.role === 'user' && user.sellerStatus === 'approved') {
      promoted += 1;
      console.log(`${prefix}promote ${user.email}: role user -> seller (sellerStatus=approved)`);
      if (!dryRun) await User.collection.updateOne({ _id: user._id }, { $set: { role: 'seller' } });
    }

    if (demote) {
      demoted += 1;
      if (!dryRun) await User.collection.updateOne({ _id: user._id }, { $set: { role: 'user' } });
      const filter = { sellerId: user.id, status: { $in: ['active', 'pending'] as const } };
      if (dryRun) {
        listingsHidden += await Listing.countDocuments(filter);
      } else {
        const result = await Listing.collection.updateMany(filter, { $set: { status: 'rejected' } });
        listingsHidden += result.modifiedCount;
      }
    }
  }

  console.log(
    `${prefix}Done: demoted=${demoted} promoted=${promoted} applicationsCreated=${applicationsCreated} listingsHidden=${listingsHidden}`,
  );
}

async function main(): Promise<void> {
  await connectDb();
  await fixSellerRoles();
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
