export function isValidInviteCode(code: string) {
  return /^\d{6}$/.test(code);
}

export function shouldRegisterInvite(isNewUser: boolean, code: string) {
  return isNewUser && isValidInviteCode(code);
}

export function isRetryableInviteRegistrationError(error: unknown) {
  const requestError = error as {
    code?: string | number;
    response?: { status?: number };
  };
  const status = requestError.response?.status;
  return status === undefined
    ? requestError.code === undefined ||
        ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(
          String(requestError.code)
        )
    : status === 408 || status === 429 || status >= 500;
}

export function isInvalidInviteCodeError(error: unknown) {
  const err = error as {
    code?: string;
    response?: { data?: { code?: string } };
  };
  return (
    String(err?.response?.data?.code ?? err?.code).toLowerCase() ===
    'invite_code_invalid'
  );
}
