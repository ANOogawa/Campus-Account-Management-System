import { db } from './firebase';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { UserMaster, EmploymentStatus } from '@/types/firestore';

export type UserProfile = UserMaster;

// Client Componentに渡すためのシリアライズ可能なUserProfile型
export type UserProfileSerializable = {
    id: string;
    last_name: string;
    first_name: string;
    department: string;
    employment_status: EmploymentStatus;
    is_admin: boolean;
};

const SESSION_COOKIE_NAME = 'session_token';
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7日間

function getSessionSecret(): string {
    const secret = process.env.SESSION_SECRET;
    if (!secret || secret.length < 32) {
        if (process.env.NODE_ENV === 'production') {
            throw new Error('SESSION_SECRET environment variable must be set (min 32 chars) in production');
        }
        return 'dev-only-fallback-secret-not-for-production!';
    }
    return secret;
}

function signSession(email: string): string {
    const secret = getSessionSecret();
    const hmac = crypto.createHmac('sha256', secret).update(email).digest('hex');
    const payload = Buffer.from(JSON.stringify({ email })).toString('base64url');
    return `${payload}.${hmac}`;
}

function verifySession(token: string): string | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        const email = data.email;
        if (typeof email !== 'string') return null;
        const secret = getSessionSecret();
        const expected = crypto.createHmac('sha256', secret).update(email).digest('hex');
        if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
            return null;
        }
        return email;
    } catch {
        return null;
    }
}

/**
 * セッションから現在のユーザーメールアドレスを取得
 */
export async function getSessionEmail(): Promise<string | null> {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    
    if (!sessionToken) {
        return null;
    }

    return verifySession(sessionToken);
}

/**
 * セッションを作成
 */
export async function createSession(email: string): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, signSession(email), {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: SESSION_MAX_AGE,
        path: '/',
    });
}

/**
 * セッションを削除
 */
export async function deleteSession(): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * パスワードをハッシュ化
 */
export async function hashPassword(password: string): Promise<string> {
    const saltRounds = 10;
    return await bcrypt.hash(password, saltRounds);
}

/**
 * パスワードを検証
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
    return await bcrypt.compare(password, hash);
}

/**
 * 安全なランダム初期パスワードを生成
 */
export function generateInitialPassword(): string {
    return crypto.randomBytes(16).toString('base64url');
}

/**
 * ログイン認証
 */
export async function authenticateUser(email: string, password: string): Promise<UserMaster | null> {
    try {
        const snapshot = await db.collection('user_master').doc(email).get();

        if (!snapshot.exists) {
            console.warn('[Auth] User not found in Firestore:', email);
            return null;
        }

        const data = snapshot.data();
        if (!data) {
            return null;
        }

        if (!data.password_hash) {
            console.warn('[Auth] User has no password set:', email);
            return null;
        }

        // パスワード検証
        const isValidPassword = await verifyPassword(password, data.password_hash);
        if (!isValidPassword) {
            console.warn('[Auth] Invalid password for user:', email);
            return null;
        }

        return {
            id: email,
            last_name: data.last_name || '',
            first_name: data.first_name || '',
            department: data.department || '',
            employment_status: data.employment_status || 'その他',
            is_admin: data.is_admin || false,
            updated_at: data.updated_at
        };
    } catch (e) {
        console.error("[Auth] Firestore error:", e);
        return null;
    }
}

/**
 * Get current authenticated user details from Firestore
 */
export async function getCurrentUser(email: string): Promise<UserMaster | null> {
    try {
        const snapshot = await db.collection('user_master').doc(email).get();

        if (!snapshot.exists) {
            console.warn('[Auth] User not found in Firestore:', email);
            return null;
        }

        const data = snapshot.data();

        return {
            id: email,
            last_name: data?.last_name || '',
            first_name: data?.first_name || '',
            department: data?.department || '',
            employment_status: data?.employment_status || 'その他',
            is_admin: data?.is_admin || false,
            updated_at: data?.updated_at
        };
    } catch (e) {
        console.error("[Auth] Firestore error:", e);
        return null;
    }
}
