export async function request(path, data) {
  const options = { headers: { 'X-Schedulo': '1' } };
  if (data !== undefined) {
    options.method = 'POST';
    if (data instanceof FormData) options.body = data;
    else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
  }
  const response = await fetch('/api/' + path, options);
  if (response.status === 204) return;
  if (response.ok && path === 'calendar.ics') return response.blob();
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'The server could not complete your request.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export function downloadCalendar(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schedulo.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
