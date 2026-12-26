const COMMON_PASSWORDS = new Set([
  'password1234',
  'password123!',
  'qwerty123456',
  '123456789012',
  'admin1234567',
  'welcome12345',
  'hotel1234567',
  'recepcion123',
  'contraseña123',
  'contrasena123',
  'letmein12345',
  'changeme1234',
  'passw0rd1234',
  'qwertyuiop12',
  'iloveyou1234',
  'football1234',
  'monkey123456',
  'abc123456789',
]);

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordValidationContext {
  email?: string;
  fullName?: string;
  hotelName?: string;
}

export interface PasswordValidationResult {
  valid: boolean;
  violations: string[];
}

export function validatePasswordPolicy(
  password: string,
  context?: PasswordValidationContext,
): PasswordValidationResult {
  const violations: string[] = [];

  if (password.length < PASSWORD_MIN_LENGTH) {
    violations.push(`Debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    violations.push(`No puede superar los ${PASSWORD_MAX_LENGTH} caracteres.`);
  }
  if (!/[A-Z]/.test(password)) {
    violations.push('Debe incluir al menos una letra mayúscula.');
  }
  if (!/[a-z]/.test(password)) {
    violations.push('Debe incluir al menos una letra minúscula.');
  }
  if (!/[0-9]/.test(password)) {
    violations.push('Debe incluir al menos un número.');
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    violations.push('Debe incluir al menos un símbolo.');
  }

  const normalized = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) {
    violations.push('La contraseña elegida es demasiado común.');
  }

  if (context?.email) {
    const localPart = context.email.split('@')[0]?.toLowerCase() ?? '';
    if (localPart.length >= 4 && normalized.includes(localPart)) {
      violations.push('No puede contener partes de tu correo electrónico.');
    }
  }

  if (context?.hotelName) {
    const hotelToken = context.hotelName.trim().toLowerCase();
    if (hotelToken.length >= 3 && normalized.includes(hotelToken)) {
      violations.push('No puede contener el nombre del establecimiento.');
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
