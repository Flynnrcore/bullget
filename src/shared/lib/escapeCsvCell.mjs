export const escapeCsvCell = (value) => {
  const text = String(value);
  const safeValue = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? `'${text}` : text;

  return `"${safeValue.replace(/"/g, '""')}"`;
};
