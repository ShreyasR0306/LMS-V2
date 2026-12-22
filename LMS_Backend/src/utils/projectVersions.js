const comparableValue = (field, value) => {
  if (field === 'features') return Array.isArray(value) ? value : String(value || '').split(',').map((feature) => feature.trim()).filter(Boolean);
  if (field === 'licenseTypes') return value || [];
  return value === undefined || value === null || value === '' ? null : value;
};

const getChangedProjectFields = (current, incoming, fields) => fields.filter((field) => (
  JSON.stringify(comparableValue(field, incoming[field])) !== JSON.stringify(comparableValue(field, current[field]))
));

module.exports = { getChangedProjectFields };
