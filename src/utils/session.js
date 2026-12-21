// src/utils/session.js
export function getClientSessionId() {
  let sid = localStorage.getItem('vitalis_session_id');
  if (!sid) {
    sid = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('vitalis_session_id', sid);
  }
  return sid;
}

export function resetChatSessionId() {
  const sid = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem('vitalis_session_id', sid);
  return sid;
}

export function getRequestHeaders(extra = {}) {
  const token = localStorage.getItem('vitalis_token');
  const headers = {
    'x-client-session': getClientSessionId(),
    ...extra
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}
