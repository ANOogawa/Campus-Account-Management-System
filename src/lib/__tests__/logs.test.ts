import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockAdd = vi.fn().mockResolvedValue({ id: 'log123' });
const mockOrderBy = vi.fn();
const mockLimit = vi.fn();
const mockGet = vi.fn();

vi.mock('../firebase', () => ({
  db: {
    collection: vi.fn(() => ({
      add: mockAdd,
      orderBy: mockOrderBy,
    })),
  },
}));

// Mock firebase-admin/firestore Timestamp
vi.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: vi.fn(() => ({ seconds: 1000, nanoseconds: 0, toDate: () => new Date('2025-01-01') })),
  },
}));

// Chain: collection().orderBy().limit().get()
mockOrderBy.mockReturnValue({ limit: mockLimit });
mockLimit.mockReturnValue({ get: mockGet });

import {
  logUserMasterChange,
  logSystemAction,
  getUserMasterLogs,
  getSystemLogs,
} from '../logs';

describe('logUserMasterChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockReturnValue({ limit: mockLimit });
    mockLimit.mockReturnValue({ get: mockGet });
  });

  it('logs a CREATE action', async () => {
    await logUserMasterChange(
      'CREATE',
      'user@example.com',
      'admin@example.com',
      'Admin User',
      undefined,
      { id: 'user@example.com', last_name: '田中', first_name: '太郎', department: '情報部', employment_status: '正職員', is_admin: false }
    );

    expect(mockAdd).toHaveBeenCalledTimes(1);
    const logData = mockAdd.mock.calls[0][0];
    expect(logData.log_type).toBe('user_master_change');
    expect(logData.action).toBe('CREATE');
    expect(logData.target_user_id).toBe('user@example.com');
    expect(logData.operator_id).toBe('admin@example.com');
    expect(logData.description).toBe('ユーザーを作成しました');
  });

  it('logs a DELETE action', async () => {
    await logUserMasterChange(
      'DELETE',
      'user@example.com',
      'admin@example.com',
      'Admin User',
      { id: 'user@example.com', last_name: '田中', first_name: '太郎', department: '情報部', employment_status: '正職員', is_admin: false },
      undefined
    );

    const logData = mockAdd.mock.calls[0][0];
    expect(logData.action).toBe('DELETE');
    expect(logData.description).toBe('ユーザーを削除しました');
  });

  it('logs an UPDATE action with changed fields', async () => {
    await logUserMasterChange(
      'UPDATE',
      'user@example.com',
      'admin@example.com',
      'Admin User',
      { id: 'user@example.com', last_name: '田中', first_name: '太郎', department: '情報部', employment_status: '正職員', is_admin: false },
      { id: 'user@example.com', last_name: '田中', first_name: '太郎', department: '総務部', employment_status: '正職員', is_admin: true }
    );

    const logData = mockAdd.mock.calls[0][0];
    expect(logData.action).toBe('UPDATE');
    expect(logData.changed_fields).toContain('department');
    expect(logData.changed_fields).toContain('is_admin');
    expect(logData.description).toContain('department');
    expect(logData.description).toContain('is_admin');
  });

  it('logs an UPDATE with no changed fields', async () => {
    const same = { id: 'u@e.com', last_name: 'A', first_name: 'B', department: 'C', employment_status: '正職員' as const, is_admin: false };
    await logUserMasterChange('UPDATE', 'u@e.com', 'op@e.com', 'Op', same, same);

    const logData = mockAdd.mock.calls[0][0];
    expect(logData.changed_fields).toBeUndefined();
    expect(logData.description).toBe('ユーザー情報を更新しました');
  });

  it('does not throw on Firestore error', async () => {
    mockAdd.mockRejectedValueOnce(new Error('DB error'));
    await expect(
      logUserMasterChange('CREATE', 'u@e.com', 'op@e.com', 'Op', undefined, undefined)
    ).resolves.toBeUndefined();
  });
});

describe('logSystemAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockReturnValue({ limit: mockLimit });
    mockLimit.mockReturnValue({ get: mockGet });
  });

  it('logs an issue action', async () => {
    await logSystemAction(
      'issue',
      'admin@example.com',
      'Admin User',
      { target_account_id: 'gst-0001@ogw3.com' },
      'gst-0001@ogw3.com'
    );

    expect(mockAdd).toHaveBeenCalledTimes(1);
    const logData = mockAdd.mock.calls[0][0];
    expect(logData.log_type).toBe('issue');
    expect(logData.operator_id).toBe('admin@example.com');
    expect(logData.target_account_id).toBe('gst-0001@ogw3.com');
  });

  it('logs without target account id', async () => {
    await logSystemAction('extend', 'op@e.com', 'Op', { date: '2025-06-01' });

    const logData = mockAdd.mock.calls[0][0];
    expect(logData.target_account_id).toBeUndefined();
  });

  it('does not throw on Firestore error', async () => {
    mockAdd.mockRejectedValueOnce(new Error('DB error'));
    await expect(
      logSystemAction('suspend', 'op@e.com', 'Op', {})
    ).resolves.toBeUndefined();
  });
});

describe('getUserMasterLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockReturnValue({ limit: mockLimit });
    mockLimit.mockReturnValue({ get: mockGet });
  });

  it('returns logs from Firestore', async () => {
    mockGet.mockResolvedValue({
      docs: [
        { id: 'log1', data: () => ({ log_type: 'user_master_change', action: 'CREATE' }) },
        { id: 'log2', data: () => ({ log_type: 'user_master_change', action: 'UPDATE' }) },
      ],
    });

    const logs = await getUserMasterLogs(50);
    expect(logs).toHaveLength(2);
    expect(logs[0].id).toBe('log1');
    expect(logs[1].action).toBe('UPDATE');
    expect(mockLimit).toHaveBeenCalledWith(50);
  });

  it('defaults to limit of 100', async () => {
    mockGet.mockResolvedValue({ docs: [] });

    await getUserMasterLogs();
    expect(mockLimit).toHaveBeenCalledWith(100);
  });

  it('returns empty array on error', async () => {
    mockGet.mockRejectedValue(new Error('DB error'));

    const logs = await getUserMasterLogs();
    expect(logs).toEqual([]);
  });
});

describe('getSystemLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockReturnValue({ limit: mockLimit });
    mockLimit.mockReturnValue({ get: mockGet });
  });

  it('returns system logs from Firestore', async () => {
    mockGet.mockResolvedValue({
      docs: [
        { id: 's1', data: () => ({ log_type: 'issue', operator_id: 'op@e.com' }) },
      ],
    });

    const logs = await getSystemLogs(10);
    expect(logs).toHaveLength(1);
    expect(logs[0].id).toBe('s1');
    expect(mockLimit).toHaveBeenCalledWith(10);
  });

  it('returns empty array on error', async () => {
    mockGet.mockRejectedValue(new Error('DB error'));

    const logs = await getSystemLogs();
    expect(logs).toEqual([]);
  });
});
