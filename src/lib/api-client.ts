/**
 * Client-side fetch wrapper that includes standard headers and token.
 * Throws on non-OK responses with the server's error message.
 */
export async function apiFetch<T = Record<string, unknown>>(
    url: string,
    options: {
        method?: string;
        body?: Record<string, unknown>;
    } = {}
): Promise<T> {
    const { method = 'GET', body } = options;
    const token = localStorage.getItem('iap_token') || '';

    const res = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
    }

    return res.json();
}
