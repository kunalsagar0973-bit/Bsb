export interface PasswordRules {
  minLength: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  rules: PasswordRules;
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  const rules: PasswordRules = {
    minLength: password.length >= 8,
    hasLower: /[a-z]/.test(password),
    hasUpper: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password),
  };

  if (!password) {
    return { score: 0, label: 'Empty', rules };
  }

  let points = 0;
  if (rules.minLength) points++;
  if (rules.hasLower && rules.hasUpper) points++;
  if (rules.hasNumber) points++;
  if (rules.hasSymbol || password.length >= 14) points++;

  if (!rules.minLength) {
    return { score: 1, label: 'Weak', rules };
  }

  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, PasswordStrength['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };
  return { score, label: labels[score], rules };
}

export const ALLOWED_OAUTH_PROVIDERS = ['google', 'github'] as const;
export type AllowedOAuthProvider = (typeof ALLOWED_OAUTH_PROVIDERS)[number];

export type AuthMode = 'signin' | 'signup' | 'reset' | 'confirm-reset';

export interface AuthFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptedTerms?: string;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isBasicEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length <= 254 && SIMPLE_EMAIL_RE.test(trimmed);
}

export function validateAuthForm(
  mode: AuthMode,
  values: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    acceptedTerms: boolean;
  },
): AuthFieldErrors {
  const errors: AuthFieldErrors = {};

  if (mode === 'signup') {
    const name = values.fullName.trim();
    if (!name) {
      errors.fullName = 'Enter your full name.';
    } else if (name.length < 2) {
      errors.fullName = 'Full name must be at least 2 characters.';
    }
  }

  if (mode !== 'confirm-reset') {
    const email = values.email.trim();
    if (!email) {
      errors.email = 'Enter your email address.';
    } else if (!isBasicEmailFormat(email)) {
      errors.email = 'Enter a valid email address (for example, name@company.com).';
    }
  }

  if (mode === 'signin') {
    if (!values.password) {
      errors.password = 'Enter your password.';
    }
  } else if (mode === 'signup' || mode === 'confirm-reset') {
    if (!values.password) {
      errors.password = mode === 'confirm-reset' ? 'Enter a new password.' : 'Create a password for your account.';
    } else if (values.password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) {
      errors.password = 'Include at least one letter and one number.';
    }

    if (!values.confirmPassword) {
      errors.confirmPassword = 'Confirm your password.';
    } else if (values.password !== values.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    if (mode === 'signup' && !values.acceptedTerms) {
      errors.acceptedTerms = 'Accept the Terms of Service and Privacy Policy to continue.';
    }
  }

  return errors;
}

export interface MappedAuthError {
  message: string;
  field: 'email' | 'password' | 'general';
  actionHint?: 'signin' | 'reset' | 'google' | 'console';
}

export function mapFirebaseAuthError(err: unknown): MappedAuthError {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        message: 'Email or password is incorrect. Double-check your credentials or reset your password.',
        field: 'password',
        actionHint: 'reset',
      };
    case 'auth/invalid-email':
      return {
        message: 'Enter a valid email address.',
        field: 'email',
      };
    case 'auth/email-already-in-use':
      return {
        message: 'An account already exists with this email address. Sign in instead or reset your password.',
        field: 'email',
        actionHint: 'signin',
      };
    case 'auth/weak-password':
      return {
        message: 'Password is too weak. Use at least 8 characters combining letters and numbers.',
        field: 'password',
      };
    case 'auth/missing-password':
      return {
        message: 'Enter your password to continue.',
        field: 'password',
      };
    case 'auth/user-disabled':
      return {
        message: 'This account has been disabled. Contact VARKYRO support for assistance.',
        field: 'general',
      };
    case 'auth/too-many-requests':
      return {
        message: 'Too many attempts detected. Wait a few minutes before trying again, or reset your password.',
        field: 'general',
        actionHint: 'reset',
      };
    case 'auth/popup-closed-by-user':
      return {
        message: 'Sign-in window was closed before completing authentication. Try again when ready.',
        field: 'general',
      };
    case 'auth/cancelled-popup-request':
      return {
        message: 'Another sign-in popup was already open. Click once and complete the active popup.',
        field: 'general',
      };
    case 'auth/popup-blocked':
      return {
        message: 'Your browser blocked the sign-in popup. Allow popups for this site or sign in with email.',
        field: 'general',
      };
    case 'auth/unauthorized-domain':
      return {
        message: 'This domain is not authorized in Firebase Authentication. Add the host under Authentication -> Settings -> Authorized domains.',
        field: 'general',
        actionHint: 'console',
      };
    case 'auth/operation-not-allowed':
      return {
        message: 'This sign-in method is not enabled in the linked Firebase project. Enable it in Firebase Console -> Authentication -> Sign-in method, or use Google Sign-In.',
        field: 'general',
        actionHint: 'google',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        message: 'An account with this email already exists using a different sign-in provider. Sign in using your original provider.',
        field: 'email',
      };
    case 'auth/network-request-failed':
      return {
        message: 'Network error while reaching authentication servers. Check your internet connection and retry.',
        field: 'general',
      };
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
    case 'otp_expired':
    case 'flow_state_expired':
    case 'flow_state_not_found':
      return {
        message: 'This verification or password reset link has expired or was already used. Request a new link to continue.',
        field: 'general',
        actionHint: 'reset',
      };
    case 'invalid_credentials':
    case 'invalid_grant':
      return {
        message: 'Email or password is incorrect. Double-check your credentials or reset your password.',
        field: 'password',
        actionHint: 'reset',
      };
    case 'user_already_exists':
    case 'email_exists':
      return {
        message: 'An account already exists with this email address. Sign in instead or reset your password.',
        field: 'email',
        actionHint: 'signin',
      };
    case 'email_not_confirmed':
      return {
        message: 'Please verify your email address from the confirmation link sent to your inbox before signing in.',
        field: 'email',
      };
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return {
        message: 'Too many authentication requests. Please wait a minute before trying again.',
        field: 'general',
      };
    case 'DB_UNAVAILABLE':
      return {
        message: 'Database is currently unavailable. Please configure PostgreSQL and retry.',
        field: 'general',
      };
    case 'ACCOUNT_DISABLED':
      return {
        message: 'This account has been disabled. Contact VARKYRO support for assistance.',
        field: 'general',
      };
    case 'provider_disabled':
      return {
        message: 'This authentication provider is not currently enabled in your configured auth project.',
        field: 'general',
        actionHint: 'google',
      };
    case 'validation_failed': {
      const serverMsg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message ?? '').trim()
          : '';
      return {
        message: serverMsg || 'Please check your input and try again.',
        field: 'general',
      };
    }
    case 'weak_password':
      return {
        message: 'Password does not meet security requirements. Use at least 8 characters with letters and numbers.',
        field: 'password',
      };
    case 'same_password':
      return {
        message: 'Your new password must be different from your previous password.',
        field: 'password',
      };
    case 'access_denied':
      return {
        message: 'Authentication was cancelled or the link is no longer valid.',
        field: 'general',
      };
    case 'auth/internal-error':
      return {
        message: 'Authentication service returned an unexpected error. Please retry in a moment.',
        field: 'general',
      };
    default: {
      const rawMsg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : err instanceof Error
          ? err.message
          : '';
      const lower = rawMsg.toLowerCase();
      if (lower.includes('invalid login credentials')) {
        return {
          message: 'Email or password is incorrect. Double-check your credentials or reset your password.',
          field: 'password',
          actionHint: 'reset',
        };
      }
      if (lower.includes('email not confirmed')) {
        return {
          message: 'Please confirm your email address via the link in your inbox before signing in.',
          field: 'email',
        };
      }
      if (lower.includes('user already registered')) {
        return {
          message: 'An account already exists with this email address. Sign in instead or reset your password.',
          field: 'email',
          actionHint: 'signin',
        };
      }
      if (lower.includes('expired') || lower.includes('otp_expired') || lower.includes('invalid token')) {
        return {
          message: 'This link has expired or is invalid. Request a new password reset or verification link.',
          field: 'general',
          actionHint: 'reset',
        };
      }
      return {
        message: rawMsg || 'Authentication failed. Please try again.',
        field: 'general',
      };
    }
  }
}

export const mapAuthError = mapFirebaseAuthError;
