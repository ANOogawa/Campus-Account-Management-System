import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuthenticateUser, mockCreateSession } = vi.hoisted(() => ({
  mockAuthenticateUser: vi.fn(),
  mockCreateSession: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  authenticateUser: mockAuthenticateUser,
  createSession: mockCreateSession,
}));

import { POST } from '../login/route';

function makeRequest(body: Record<string, unknown>): Request {
  return new Request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 when email is missing', async () => {
    const res = await POST(makeRequest({ password: 'pass' }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('メールアドレス');
  });

  it('returns 400 when password is missing', async () => {
    const res = await POST(makeRequest({ email: 'user@example.com' }));
    expect(res.status).toBe(400);
  });

  it('returns 401 when authentication fails', async () => {
    mockAuthenticateUser.mockResolvedValue(null);

    const res = await POST(makeRequest({ email: 'user@example.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('パスワード');
  });

  it('returns success and creates session on valid login', async () => {
    mockAuthenticateUser.mockResolvedValue({
      id: 'user@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報部',
      employment_status: '正職員',
      is_admin: false,
    });
    mockCreateSession.mockResolvedValue(undefined);

    const res = await POST(makeRequest({ email: 'user@example.com', password: 'user' }));
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.user.id).toBe('user@example.com');
    expect(data.user.last_name).toBe('田中');
    expect(mockCreateSession).toHaveBeenCalledWith('user@example.com');
  });

  it('does not include password_hash in response', async () => {
    mockAuthenticateUser.mockResolvedValue({
      id: 'user@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報部',
      employment_status: '正職員',
      is_admin: false,
      password_hash: 'secret_hash',
    });
    mockCreateSession.mockResolvedValue(undefined);

    const res = await POST(makeRequest({ email: 'user@example.com', password: 'user' }));
    const data = await res.json();
    expect(data.user.password_hash).toBeUndefined();
  });
});
