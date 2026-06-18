/**
 * Format a Date or ISO string to "YYYY/MM/DD".
 */
export function formatDate(input: Date | string): string {
    const date = typeof input === 'string' ? new Date(input) : input;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}/${month}/${day}`;
}

/**
 * Format a Date or ISO string to "YYYY/MM/DD HH:mm".
 */
export function formatDateTime(input: Date | string): string {
    const date = typeof input === 'string' ? new Date(input) : input;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}/${month}/${day} ${hours}:${minutes}`;
}

/**
 * Get a Date that is N months from now.
 */
export function getDateMonthsFromNow(months: number): Date {
    const date = new Date();
    date.setMonth(date.getMonth() + months);
    return date;
}

/**
 * Check if a date exceeds the maximum allowed months from now.
 * Returns true if the date is beyond the limit.
 */
export function exceedsMonthLimit(date: Date | string, months: number): boolean {
    const target = typeof date === 'string' ? new Date(date) : date;
    return target > getDateMonthsFromNow(months);
}
