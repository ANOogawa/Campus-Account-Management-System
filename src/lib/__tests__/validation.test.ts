import { describe, it, expect } from 'vitest';
import {
  FIELD_MAX_LENGTHS,
  validateLength,
  validateEmail,
  validateUserMaster,
  validateGuestAccount,
} from '../validation';

describe('validateLength', () => {
  it('returns null for undefined input', () => {
    expect(validateLength(undefined, 10, 'field')).toBeNull();
  });

  it('returns null when value is within limit', () => {
    expect(validateLength('abc', 10, 'field')).toBeNull();
  });

  it('returns null when value is exactly at limit', () => {
    expect(validateLength('a'.repeat(10), 10, 'field')).toBeNull();
  });

  it('returns error when value exceeds limit', () => {
    const result = validateLength('a'.repeat(11), 10, 'テスト');
    expect(result).not.toBeNull();
    expect(result!.field).toBe('テスト');
    expect(result!.message).toContain('10文字以内');
    expect(result!.message).toContain('11文字');
  });

  it('returns null for empty string', () => {
    expect(validateLength('', 10, 'field')).toBeNull();
  });
});

describe('validateEmail', () => {
  it('returns null for undefined input', () => {
    expect(validateEmail(undefined)).toBeNull();
  });

  it('returns null for a valid email', () => {
    expect(validateEmail('user@example.com')).toBeNull();
  });

  it('returns error for email without @', () => {
    const result = validateEmail('userexample.com');
    expect(result).not.toBeNull();
    expect(result!.message).toContain('メールアドレス');
  });

  it('returns error for email without domain', () => {
    const result = validateEmail('user@');
    expect(result).not.toBeNull();
  });

  it('returns error for email without local part', () => {
    const result = validateEmail('@example.com');
    expect(result).not.toBeNull();
  });

  it('returns error for email exceeding max length', () => {
    const longEmail = 'a'.repeat(45) + '@b.com'; // 51 chars
    const result = validateEmail(longEmail);
    expect(result).not.toBeNull();
    expect(result!.message).toContain(`${FIELD_MAX_LENGTHS.email}文字以内`);
  });

  it('uses custom field name in error message', () => {
    const result = validateEmail('invalid', '承認者メール');
    expect(result).not.toBeNull();
    expect(result!.field).toBe('承認者メール');
  });

  it('returns null for email with subdomain', () => {
    expect(validateEmail('user@mail.example.com')).toBeNull();
  });

  it('returns error for email with spaces', () => {
    const result = validateEmail('user @example.com');
    expect(result).not.toBeNull();
  });
});

describe('validateUserMaster', () => {
  it('returns null when all fields are valid', () => {
    const result = validateUserMaster({
      id: 'user@example.com',
      last_name: '田中',
      first_name: '太郎',
      department: '情報システム部',
    });
    expect(result).toBeNull();
  });

  it('returns null when no fields are provided', () => {
    expect(validateUserMaster({})).toBeNull();
  });

  it('returns error for invalid email in id', () => {
    const result = validateUserMaster({ id: 'not-an-email' });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('メールアドレス');
  });

  it('returns error when last_name exceeds max length', () => {
    const result = validateUserMaster({
      last_name: 'あ'.repeat(FIELD_MAX_LENGTHS.last_name + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('姓');
  });

  it('returns error when first_name exceeds max length', () => {
    const result = validateUserMaster({
      first_name: 'あ'.repeat(FIELD_MAX_LENGTHS.first_name + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('名');
  });

  it('returns error when department exceeds max length', () => {
    const result = validateUserMaster({
      department: 'あ'.repeat(FIELD_MAX_LENGTHS.department + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('所属');
  });

  it('returns only the first error when multiple fields are invalid', () => {
    const result = validateUserMaster({
      id: 'invalid',
      last_name: 'あ'.repeat(FIELD_MAX_LENGTHS.last_name + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('メールアドレス');
  });
});

describe('validateGuestAccount', () => {
  it('returns null when all fields are valid', () => {
    const result = validateGuestAccount({
      last_name: '山田',
      first_name: '花子',
      department: '総務部',
      usage_purpose: 'テスト用途',
      approver_email: 'approver@example.com',
    });
    expect(result).toBeNull();
  });

  it('returns null when no fields are provided', () => {
    expect(validateGuestAccount({})).toBeNull();
  });

  it('returns error when last_name exceeds max length', () => {
    const result = validateGuestAccount({
      last_name: 'あ'.repeat(FIELD_MAX_LENGTHS.last_name + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('姓');
  });

  it('returns error when first_name exceeds max length', () => {
    const result = validateGuestAccount({
      first_name: 'あ'.repeat(FIELD_MAX_LENGTHS.first_name + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('名');
  });

  it('returns error when department exceeds max length', () => {
    const result = validateGuestAccount({
      department: 'あ'.repeat(FIELD_MAX_LENGTHS.department + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('所属');
  });

  it('returns error when usage_purpose exceeds max length', () => {
    const result = validateGuestAccount({
      usage_purpose: 'あ'.repeat(FIELD_MAX_LENGTHS.usage_purpose + 1),
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('用途');
  });

  it('returns error for invalid approver_email', () => {
    const result = validateGuestAccount({
      approver_email: 'not-an-email',
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('承認者メールアドレス');
  });

  it('validates approver_id when approver_email is not set', () => {
    const result = validateGuestAccount({
      approver_id: 'not-an-email',
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('承認者メールアドレス');
  });

  it('returns first error when multiple fields are invalid', () => {
    const result = validateGuestAccount({
      last_name: 'あ'.repeat(FIELD_MAX_LENGTHS.last_name + 1),
      approver_email: 'invalid',
    });
    expect(result).not.toBeNull();
    expect(result!.field).toBe('姓');
  });
});

describe('FIELD_MAX_LENGTHS', () => {
  it('has expected limits', () => {
    expect(FIELD_MAX_LENGTHS.email).toBe(50);
    expect(FIELD_MAX_LENGTHS.last_name).toBe(20);
    expect(FIELD_MAX_LENGTHS.first_name).toBe(20);
    expect(FIELD_MAX_LENGTHS.department).toBe(50);
    expect(FIELD_MAX_LENGTHS.usage_purpose).toBe(200);
  });
});
