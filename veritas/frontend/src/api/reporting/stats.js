import API_BASE_URL from "../../config";
export const fetchHomeDashboard = async (options = {}) => {
  const res = await fetch(`${API_BASE_URL}/stats/home-dashboard`, {
    credentials: "include",
    signal: options.signal,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.details || body.error || "Error loading dashboard");
    err.code = body.code;
    err.status = res.status;
    throw err;
  }
  return body;
};
