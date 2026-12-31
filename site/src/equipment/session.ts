import {version} from './google';

// A rejected operation may belong to a different account during migration.
// Verify the current owner's session independently. Never replay a write.
export async function sessionRejected(token: string, id?: string) {
  if (!id || !token) return true;
  try {
    await version(token, id);
    return false;
  } catch (error) {
    return error instanceof Error && error.message === '401';
  }
}
// Google answers 404 both for a deleted sheet and for another account's sheet.
export async function sheetMissing(token: string, id: string) {
  try {
    await version(token, id);
    return false;
  } catch (error) {
    return error instanceof Error && error.message === '404';
  }
}
