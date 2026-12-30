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
