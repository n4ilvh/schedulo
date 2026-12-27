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
  let response;
  try {
    response = await fetch('/api/' + path, options);
  } catch {
    throw new Error('Can’t reach Schedulo. Check that the server is running and try again.');
  }
  if (response.status === 204) return;
  const type = response.headers.get('content-type') || '';
  if (response.ok && path === 'calendar.ics' && type.startsWith('text/calendar')) return response.blob();
  if (!type.startsWith('application/json')) {
    throw new Error('Open Schedulo through its Express server. For local development, run npm start and open http://localhost:3000.');
  }
  const result = await response.json();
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
