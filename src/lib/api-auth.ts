import { NextResponse } from 'next/server';
import { getSessionEmail, getCurrentUser } from './auth';
import { UserMaster } from '@/types/firestore';

interface AuthResult {
    email: string;
    user: UserMaster;
}

type AuthErrorResponse = NextResponse;

/**
 * Require authenticated staff user (employment_status === '正職員').
 * Returns { email, user } on success, or a NextResponse error.
 */
export async function requireStaff(): Promise<AuthResult | AuthErrorResponse> {
    const email = await getSessionEmail();
    if (!email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await getCurrentUser(email);
    if (!user || user.employment_status !== '正職員') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return { email, user };
}

/**
 * Require authenticated admin user (is_admin === true).
 * Returns { email, user } on success, or a NextResponse error.
 */
export async function requireAdmin(): Promise<AuthResult | AuthErrorResponse> {
    const email = await getSessionEmail();
    if (!email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await getCurrentUser(email);
    if (!user || !user.is_admin) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return { email, user };
}

/**
 * Require any authenticated user.
 * Returns { email, user } on success (user may be null if not in user_master),
 * or a NextResponse error for unauthenticated requests.
 */
export async function requireAuth(): Promise<{ email: string; user: UserMaster | null } | AuthErrorResponse> {
    const email = await getSessionEmail();
    if (!email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await getCurrentUser(email);
    return { email, user };
}

/**
 * Type guard: checks if the auth result is an error response.
 */
export function isAuthError(result: AuthResult | { email: string; user: UserMaster | null } | AuthErrorResponse): result is AuthErrorResponse {
    return result instanceof NextResponse;
}

/**
 * Format operator name from a UserMaster record.
 */
export function getOperatorName(user: UserMaster): string {
    return `${user.last_name} ${user.first_name}`;
}
