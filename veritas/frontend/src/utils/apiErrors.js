export async function readApiErrorPayload(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}
export function createApiError(message, { code, status, ...rest } = {}) {
  const err = new Error(message);
  if (code) err.code = code;
  if (status) err.status = status;
  Object.assign(err, rest);
  return err;
}
