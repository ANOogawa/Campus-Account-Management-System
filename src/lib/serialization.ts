import { GuestAccount, UserMaster } from '@/types/firestore';
import { GuestAccountSerializable } from '@/components/ManagementTable';
import { UserProfileSerializable } from './auth';

/**
 * Convert Firestore GuestAccount (with Timestamps) to a serializable version
 * suitable for passing to client components.
 */
export function serializeGuestAccount(acc: GuestAccount): GuestAccountSerializable {
    return {
        ...acc,
        expiration_date: acc.expiration_date.toDate().toISOString(),
        requested_expiration_date: acc.requested_expiration_date ? acc.requested_expiration_date.toDate().toISOString() : null,
        last_updated_date: acc.last_updated_date.toDate().toISOString(),
        created_at: acc.created_at ? acc.created_at.toDate().toISOString() : undefined,
        archived_at: acc.archived_at ? acc.archived_at.toDate().toISOString() : undefined,
    };
}

/**
 * Convert a UserMaster to a serializable profile (strips Timestamps and password_hash).
 */
export function serializeUserProfile(user: UserMaster): UserProfileSerializable {
    return {
        id: user.id,
        last_name: user.last_name,
        first_name: user.first_name,
        department: user.department,
        employment_status: user.employment_status,
        is_admin: user.is_admin,
    };
}

/**
 * Map raw Firestore document data to a UserMaster object with safe defaults.
 */
export function mapFirestoreToUserMaster(email: string, data: FirebaseFirestore.DocumentData): UserMaster {
    return {
        id: email,
        last_name: data.last_name || '',
        first_name: data.first_name || '',
        department: data.department || '',
        employment_status: data.employment_status || 'その他',
        is_admin: data.is_admin || false,
        password_hash: data.password_hash,
        updated_at: data.updated_at,
    };
}
