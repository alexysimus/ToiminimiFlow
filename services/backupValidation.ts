/**
 * backupValidation.ts
 *
 * Lightweight schema & safety validator for Toiminimi Flow JSON backups.
 * Accepts:
 *   1. Marked v2 backups (`app: "toiminimi-flow"`)
 *   2. Raw ledger snapshots / auto-backups (`syncMeta` + entity collections)
 *   3. Legacy unmarked backups created before the `app` marker existed
 * Rejects:
 *   - Files larger than 10 MB
 *   - Non-JSON, primitives, arrays, or empty objects
 *   - Objects containing prototype-pollution keys (`__proto__`, `constructor`, `prototype`)
 *   - Files explicitly marked as belonging to another app
 *   - Unrelated JSON files (e.g. `package.json`, `tsconfig.json`, browser exports)
 */

export const BACKUP_APP_ID = 'toiminimi-flow';
export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const ARRAY_KEYS = [
  'invoices',
  'expenses',
  'salesSettlements',
  'mileageEntries',
  'customers',
  'auditLogs',
] as const;

const OBJECT_KEYS = ['homeOffice', 'taxSettings', 'businessInfo', 'syncMeta'] as const;

const CORE_DOMAIN_KEYS = [
  'invoices',
  'expenses',
  'salesSettlements',
  'mileageEntries',
  'homeOffice',
  'taxSettings',
  'businessInfo',
  'customers',
] as const;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type BackupValidationResult =
  | {
      valid: true;
      data: Record<string, any>;
      isMarkedBackup: boolean;
      isLegacy: boolean;
      reason?: undefined;
    }
  | {
      valid: false;
      reason: string;
      data?: undefined;
      isMarkedBackup?: undefined;
      isLegacy?: undefined;
    };

const isPlainObject = (value: unknown): value is Record<string, any> => {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
};

const hasDangerousOwnKey = (obj: Record<string, any>): boolean => {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) return true;
  }
  return false;
};

/**
 * Validate a parsed JSON value to verify it is a genuine Toiminimi Flow backup.
 */
export const validateBackupPayload = (input: unknown): BackupValidationResult => {
  if (!isPlainObject(input)) {
    return {
      valid: false,
      reason: 'This file is not a valid backup object.',
    };
  }

  if (hasDangerousOwnKey(input)) {
    return {
      valid: false,
      reason: 'This file contains unsupported keys and was rejected for safety.',
    };
  }

  // Explicit app marker check
  if (input.app !== undefined && input.app !== BACKUP_APP_ID) {
    return {
      valid: false,
      reason: 'This backup file appears to be from a different app.',
    };
  }

  const isMarkedByApp = input.app === BACKUP_APP_ID;
  const isMarkedByVersion =
    typeof input.appVersion === 'string' && /^\d+\.\d+-vero-/i.test(input.appVersion);
  const isMarkedBackup = isMarkedByApp || isMarkedByVersion;

  // Validate every present array collection
  for (const key of ARRAY_KEYS) {
    if (input[key] === undefined) continue;
    if (!Array.isArray(input[key])) {
      return {
        valid: false,
        reason: `Backup field "${key}" has an unexpected format.`,
      };
    }
    for (const item of input[key]) {
      if (!isPlainObject(item) || hasDangerousOwnKey(item)) {
        return {
          valid: false,
          reason: `Backup contains an invalid entry inside "${key}".`,
        };
      }
    }
  }

  // Validate every present object section
  for (const key of OBJECT_KEYS) {
    if (input[key] === undefined) continue;
    if (!isPlainObject(input[key]) || hasDangerousOwnKey(input[key])) {
      return {
        valid: false,
        reason: `Backup field "${key}" has an unexpected format.`,
      };
    }
  }

  const presentCoreKeys = CORE_DOMAIN_KEYS.filter((k) => input[k] !== undefined);
  if (presentCoreKeys.length === 0) {
    return {
      valid: false,
      reason: 'This JSON file is not a Toiminimi Flow backup.',
    };
  }

  // For unmarked files (no `app` / `appVersion`), confirm at least one recognizable domain signature
  if (!isMarkedBackup) {
    const hasEntityArrayWithId = ARRAY_KEYS.some((k) => {
      const arr = input[k];
      return Array.isArray(arr) && arr.length > 0 && typeof arr[0].id === 'string';
    });
    const hasEmptyCoreArray = (
      ['invoices', 'expenses', 'salesSettlements', 'mileageEntries', 'customers'] as const
    ).some((k) => Array.isArray(input[k]));
    const biz = input.businessInfo;
    const hasBizSignature =
      isPlainObject(biz) &&
      (typeof biz.businessId === 'string' || Array.isArray(biz.bankAccounts));
    const tax = input.taxSettings;
    const hasTaxSignature =
      isPlainObject(tax) &&
      (typeof tax.vatPeriod === 'string' ||
        typeof tax.personalTaxRate === 'number' ||
        typeof tax.financialYear === 'number');
    const home = input.homeOffice;
    const hasHomeSignature =
      isPlainObject(home) &&
      (typeof home.method === 'string' ||
        Object.keys(home).some((k) => /^20\d{2}$/.test(k)));

    if (
      !hasEntityArrayWithId &&
      !hasEmptyCoreArray &&
      !hasBizSignature &&
      !hasTaxSignature &&
      !hasHomeSignature
    ) {
      return {
        valid: false,
        reason: 'This JSON file does not match the Toiminimi Flow backup format.',
      };
    }
  }

  return {
    valid: true,
    data: input,
    isMarkedBackup,
    isLegacy: !isMarkedBackup,
  };
};

/**
 * Parse raw JSON text safely (with size cap) and validate it as a Toiminimi Flow backup.
 */
export const parseAndValidateBackupJson = (rawText: string): BackupValidationResult => {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return {
      valid: false,
      reason: 'The selected file is empty.',
    };
  }

  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(rawText).byteLength
      : rawText.length;

  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    return {
      valid: false,
      reason: 'This file is too large (maximum backup size is 10 MB).',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      valid: false,
      reason: 'The selected file is not valid JSON.',
    };
  }

  return validateBackupPayload(parsed);
};
