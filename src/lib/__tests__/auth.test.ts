/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock firebase module before importing auth
vi.mock('../firebase', () => ({
  db: {
    collection: vi.fn(() => ({
      doc: vi.fn(() => ({
        get: vi.fn(),
        update: vi.fn(),
      })),
    })),
  },
}));

// Mock next/headers
vi.mock('next/headers', () => ({
  cookies: vi.fn(() => Promise.resolve({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

// Mock bcryptjs
vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn((password: string) => Promise.resolve(`hashed_${password}`)),
    compare: vi.fn((password: string, hash: string) => Promise.resolve(hash === `hashed_${password}`)),
  },
}));

import { db } from '../firebase';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import {
  generateInitialPassword,
  hashPassword,
  verifyPassword,
  getSessionEmail,
  createSession,
  deleteSession,
  authenticateUser,
  getCurrentUser,
} from '../auth';

describe('generateInitialPassword', () => {
  it('extracts the local part before @', () => {
    expect(generateInitialPassword('user@example.com')).toBe('user');
  });

  it('handles email with dots in local part', () => {
    expect(generateInitialPassword('first.last@example.com')).toBe('first.last');
  });

  it('throws for string without @', () => {
    expect(() => generateInitialPassword('noemail')).toThrow('Invalid email format');
  });

  it('returns empty string for email starting with @', () => {
    expect(generateInitialPassword('@example.com')).toBe('');
  });
});

describe('hashPassword', () => {
  it('hashes a password', async () => {
    const result = await hashPassword('mypassword');
    expect(result).toBe('hashed_mypassword');
    expect(bcrypt.hash).toHaveBeenCalledWith('mypassword', 10);
  });
});

describe('verifyPassword', () => {
  it('returns true for matching password and hash', async () => {
    const result = await verifyPassword('mypassword', 'hashed_mypassword');
    expect(result).toBe(true);
  });

  it('returns false for non-matching password', async () => {
    const result = await verifyPassword('wrong', 'hashed_mypassword');
    expect(result).toBe(false);
  });
});

describe('getSessionEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns email from session cookie', async () => {
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn((name: string) => name === 'session_token' ? { name: 'session_token', value: 'user@example.com' } : undefined),
      set: vi.fn(),
      delete: vi.fn(),
    } as any);

    const result = await getSessionEmail();
    expect(result).toBe('user@example.com');
  });

  it('returns null when no session cookie exists', async () => {
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn(() => undefined),
      set: vi.fn(),
      delete: vi.fn(),
    } as any);

    const result = await getSessionEmail();
    expect(result).toBeNull();
  });
});

describe('createSession', () => {
  it('sets session cookie with correct options', async () => {
    const mockSet = vi.fn();
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn(),
      set: mockSet,
      delete: vi.fn(),
    } as any);

    await createSession('user@example.com');

    expect(mockSet).toHaveBeenCalledWith('session_token', 'user@example.com', {
      httpOnly: true,
      secure: false, // NODE_ENV is not 'production' in tests
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
    });
  });
});

describe('deleteSession', () => {
  it('deletes the session cookie', async () => {
    const mockDelete = vi.fn();
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn(),
      set: vi.fn(),
      delete: mockDelete,
    } as any);

    await deleteSession();

    expect(mockDelete).toHaveBeenCalledWith('session_token');
  });
});

describe('authenticateUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when user does not exist in Firestore', async () => {
    const mockGet = vi.fn().mockResolvedValue({ exists: false });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('nouser@example.com', 'password');
    expect(result).toBeNull();
  });

  it('returns null when snapshot data is empty', async () => {
    const mockGet = vi.fn().mockResolvedValue({ exists: true, data: () => null });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'password');
    expect(result).toBeNull();
  });

  it('authenticates with initial password when no hash exists', async () => {
    const mockUpdate = vi.fn().mockResolvedValue(undefined);
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        last_name: '田中',
        first_name: '太郎',
        department: '情報部',
        employment_status: '正職員',
        is_admin: false,
      }),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: mockUpdate });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'user');
    expect(result).not.toBeNull();
    expect(result!.id).toBe('user@example.com');
    expect(result!.last_name).toBe('田中');
    expect(mockUpdate).toHaveBeenCalledWith({ password_hash: 'hashed_user' });
  });

  it('rejects wrong initial password when no hash exists', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        last_name: '田中',
        first_name: '太郎',
        department: '情報部',
        employment_status: '正職員',
        is_admin: false,
      }),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'wrong');
    expect(result).toBeNull();
  });

  it('authenticates with correct password hash', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        last_name: '田中',
        first_name: '太郎',
        department: '情報部',
        employment_status: '正職員',
        is_admin: true,
        password_hash: 'hashed_password123',
      }),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'password123');
    expect(result).not.toBeNull();
    expect(result!.is_admin).toBe(true);
  });

  it('rejects wrong password', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        last_name: '田中',
        first_name: '太郎',
        department: '情報部',
        employment_status: '正職員',
        is_admin: false,
        password_hash: 'hashed_correct',
      }),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'wrong');
    expect(result).toBeNull();
  });

  it('returns null on Firestore error', async () => {
    const mockGet = vi.fn().mockRejectedValue(new Error('Firestore down'));
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet, update: vi.fn() });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await authenticateUser('user@example.com', 'password');
    expect(result).toBeNull();
  });
});

describe('getCurrentUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns user data from Firestore', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        last_name: '山田',
        first_name: '花子',
        department: '総務部',
        employment_status: 'ゲスト',
        is_admin: false,
        password_hash: 'hash123',
      }),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await getCurrentUser('yamada@example.com');
    expect(result).not.toBeNull();
    expect(result!.id).toBe('yamada@example.com');
    expect(result!.last_name).toBe('山田');
    expect(result!.department).toBe('総務部');
  });

  it('returns null when user does not exist', async () => {
    const mockGet = vi.fn().mockResolvedValue({ exists: false });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await getCurrentUser('noone@example.com');
    expect(result).toBeNull();
  });

  it('returns null on Firestore error', async () => {
    const mockGet = vi.fn().mockRejectedValue(new Error('DB error'));
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await getCurrentUser('user@example.com');
    expect(result).toBeNull();
  });

  it('defaults missing fields', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({}),
    });
    const mockDoc = vi.fn().mockReturnValue({ get: mockGet });
    vi.mocked(db.collection).mockReturnValue({ doc: mockDoc } as any);

    const result = await getCurrentUser('user@example.com');
    expect(result).not.toBeNull();
    expect(result!.last_name).toBe('');
    expect(result!.first_name).toBe('');
    expect(result!.department).toBe('');
    expect(result!.employment_status).toBe('その他');
    expect(result!.is_admin).toBe(false);
  });
});
