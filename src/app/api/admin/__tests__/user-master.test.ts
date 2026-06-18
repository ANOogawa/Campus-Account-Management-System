import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetSessionEmail,
  mockGetCurrentUser,
  mockLogUserMasterChange,
  mockCollectionDoc,
  mockCollectionGet,
  mockDocSet,
  mockDocUpdate,
  mockDocDelete,
} = vi.hoisted(() => ({
  mockGetSessionEmail: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockLogUserMasterChange: vi.fn(),
  mockCollectionDoc: vi.fn(),
  mockCollectionGet: vi.fn(),
  mockDocSet: vi.fn(),
  mockDocUpdate: vi.fn(),
  mockDocDelete: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getSessionEmail: mockGetSessionEmail,
  getCurrentUser: mockGetCurrentUser,
}));

vi.mock('@/lib/firebase', () => ({
  db: {
    collection: vi.fn(() => ({
      doc: mockCollectionDoc,
      get: mockCollectionGet,
    })),
  },
}));

vi.mock('@/lib/logs', () => ({
  logUserMasterChange: mockLogUserMasterChange,
}));

vi.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: vi.fn(() => ({ seconds: 1000, nanoseconds: 0, toDate: () => new Date('2025-01-01') })),
  },
}));

import { GET, POST, PUT, DELETE } from '../../admin/user-master/route';

const adminUser = {
  id: 'admin@example.com',
  last_name: '管理',
  first_name: '者',
  department: '情報部',
  employment_status: '正職員',
  is_admin: true,
};

function makeRequest(method: string, body?: Record<string, unknown>, url?: string): Request {
  const opts: RequestInit = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  return new Request(url || 'http://localhost/api/admin/user-master', opts);
}

describe('GET /api/admin/user-master', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when no session', async () => {
    mockGetSessionEmail.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('returns 403 when user is not admin', async () => {
    mockGetSessionEmail.mockResolvedValue('staff@example.com');
    mockGetCurrentUser.mockResolvedValue({ ...adminUser, is_admin: false });
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('returns user list', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockCollectionGet.mockResolvedValue({
      docs: [
        {
          id: 'user1@example.com',
          data: () => ({
            last_name: '田中',
            first_name: '太郎',
            department: '情報部',
            employment_status: '正職員',
            is_admin: false,
          }),
        },
        {
          id: 'user2@example.com',
          data: () => ({
            last_name: '山田',
            first_name: '花子',
            department: '総務部',
            employment_status: 'ゲスト',
            is_admin: false,
            updated_at: { toDate: () => new Date('2025-01-15') },
          }),
        },
      ],
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.users).toHaveLength(2);
    expect(data.users[0].id).toBe('user1@example.com');
    expect(data.users[1].updated_at).toBeDefined();
  });
});

describe('POST /api/admin/user-master', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogUserMasterChange.mockResolvedValue(undefined);
  });

  it('returns 400 when required fields are missing', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);

    const res = await POST(makeRequest('POST', { id: 'new@example.com' }));
    expect(res.status).toBe(400);
  });

  it('returns 400 when user already exists', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: true }),
      set: mockDocSet,
    });

    const res = await POST(makeRequest('POST', {
      id: 'existing@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報部',
      employment_status: '正職員',
    }));

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('already exists');
  });

  it('creates a new user', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockDocSet.mockResolvedValue(undefined);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: false }),
      set: mockDocSet,
    });

    const res = await POST(makeRequest('POST', {
      id: 'new@example.com',
      last_name: '新',
      first_name: 'ユーザー',
      department: '開発部',
      employment_status: '正職員',
      is_admin: false,
    }));

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(mockDocSet).toHaveBeenCalled();
    expect(mockLogUserMasterChange).toHaveBeenCalledWith('CREATE', 'new@example.com', 'admin@example.com', expect.any(String), undefined, expect.any(Object));
  });

  it('returns 400 for invalid employment_status', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);

    const res = await POST(makeRequest('POST', {
      id: 'new@example.com',
      last_name: '新',
      first_name: 'ユーザー',
      department: '開発部',
      employment_status: 'INVALID',
    }));

    expect(res.status).toBe(400);
  });
});

describe('PUT /api/admin/user-master', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogUserMasterChange.mockResolvedValue(undefined);
  });

  it('returns 400 when id is missing', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);

    const res = await PUT(makeRequest('PUT', { last_name: '更新' }));
    expect(res.status).toBe(400);
  });

  it('returns 404 when user not found', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: false }),
      update: mockDocUpdate,
    });

    const res = await PUT(makeRequest('PUT', { id: 'missing@example.com' }));
    expect(res.status).toBe(404);
  });

  it('updates user successfully', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockDocUpdate.mockResolvedValue(undefined);

    const existingData = {
      id: 'user@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報部',
      employment_status: '正職員',
      is_admin: false,
    };

    mockCollectionDoc.mockReturnValue({
      get: vi.fn()
        .mockResolvedValueOnce({ exists: true, data: () => existingData })
        .mockResolvedValueOnce({ exists: true, data: () => ({ ...existingData, department: '総務部' }) }),
      update: mockDocUpdate,
    });

    const res = await PUT(makeRequest('PUT', {
      id: 'user@example.com',
      department: '総務部',
    }));

    expect(res.status).toBe(200);
    expect(mockDocUpdate).toHaveBeenCalled();
  });
});

describe('DELETE /api/admin/user-master', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogUserMasterChange.mockResolvedValue(undefined);
  });

  it('returns 400 when id is missing', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);

    const res = await DELETE(makeRequest('DELETE', undefined, 'http://localhost/api/admin/user-master'));
    expect(res.status).toBe(400);
  });

  it('returns 400 when trying to delete self', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);

    const res = await DELETE(makeRequest('DELETE', undefined, 'http://localhost/api/admin/user-master?id=admin@example.com'));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('yourself');
  });

  it('returns 404 when user not found', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: false }),
      delete: mockDocDelete,
    });

    const res = await DELETE(makeRequest('DELETE', undefined, 'http://localhost/api/admin/user-master?id=missing@example.com'));
    expect(res.status).toBe(404);
  });

  it('deletes user successfully', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockDocDelete.mockResolvedValue(undefined);

    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({
          id: 'target@example.com',
          last_name: '削除',
          first_name: '対象',
          department: '総務部',
          employment_status: '正職員',
          is_admin: false,
        }),
      }),
      delete: mockDocDelete,
    });

    const res = await DELETE(makeRequest('DELETE', undefined, 'http://localhost/api/admin/user-master?id=target@example.com'));
    expect(res.status).toBe(200);
    expect(mockDocDelete).toHaveBeenCalled();
    expect(mockLogUserMasterChange).toHaveBeenCalledWith('DELETE', 'target@example.com', 'admin@example.com', expect.any(String), expect.any(Object), undefined);
  });
});
