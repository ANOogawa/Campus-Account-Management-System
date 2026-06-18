import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGetSessionEmail, mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetSessionEmail: vi.fn(),
  mockGetCurrentUser: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getSessionEmail: mockGetSessionEmail,
  getCurrentUser: mockGetCurrentUser,
}));

import { GET } from '../check/route';

describe('GET /api/auth/check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when no session exists', async () => {
    mockGetSessionEmail.mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.authenticated).toBe(false);
  });

  it('returns 401 when user not found in Firestore', async () => {
    mockGetSessionEmail.mockResolvedValue('user@example.com');
    mockGetCurrentUser.mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('returns authenticated user data', async () => {
    mockGetSessionEmail.mockResolvedValue('user@example.com');
    mockGetCurrentUser.mockResolvedValue({
      id: 'user@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報部',
      employment_status: '正職員',
      is_admin: true,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.authenticated).toBe(true);
    expect(data.user.id).toBe('user@example.com');
    expect(data.user.is_admin).toBe(true);
  });
});
