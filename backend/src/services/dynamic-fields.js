const validDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

function decodeOptions(options) {
  if (Array.isArray(options)) return options;
  if (typeof options === 'string') {
    try { const parsed = JSON.parse(options); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
}

export function validateDynamicFieldValues(definitions, submitted, { requireRequired = true } = {}) {
  if (submitted == null) submitted = {};
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) return { error: 'Custom fields must be an object.' };
  if (Object.keys(submitted).length > 40) return { error: 'Submit no more than 40 custom fields.' };
  const allByKey = new Map();
  for (const field of definitions) allByKey.set(field.field_key ?? field.fieldKey, field);
  const active = definitions.filter((field) => Boolean(field.active ?? field.is_active ?? true));
  const activeByKey = new Map(active.map((field) => [field.field_key ?? field.fieldKey, field]));
  const unknown = Object.keys(submitted).find((key) => !allByKey.has(key));
  if (unknown) return { error: `The custom field “${unknown}” is not in the active form definition.` };
  const result = {};
  const requiredFiles = active.filter((field) => (field.field_type ?? field.fieldType) === 'file').map((field) => ({ key: field.field_key ?? field.fieldKey, required: Boolean(field.is_required ?? field.required) }));
  const validateValue = (key, field, value) => {
    const type = field.field_type ?? field.fieldType;
    if (type === 'file') {
      if (value != null && value !== '') return `Upload “${field.label}” as a private attachment instead of entering a file reference.`;
      return null;
    }
    const empty = value == null || value === '';
    if (empty) return null;
    if (type === 'number') {
      if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value))) return `Enter a valid number for “${field.label}”.`;
      if (!Number.isFinite(Number(value))) return `Enter a valid number for “${field.label}”.`;
    } else if (type === 'date') {
      if (!validDate(value)) return `Enter a valid date for “${field.label}”.`;
    } else if (type === 'select') {
      const options = decodeOptions(field.options);
      if (!options.includes(value)) return `Choose one of the listed options for “${field.label}”.`;
    } else if (type === 'text' || type === 'textarea') {
      if (typeof value !== 'string' || value.length > (type === 'text' ? 500 : 4000)) return `Enter valid text for “${field.label}”.`;
    } else {
      return `The field type for “${field.label}” is not supported.`;
    }
    return null;
  };
  for (const [key, value] of Object.entries(submitted)) {
    const field = activeByKey.get(key) || allByKey.get(key);
    const error = validateValue(key, field, value);
    if (error) return { error };
    result[key] = value;
  }
  if (requireRequired) for (const [key, field] of activeByKey) {
    if (!(field.is_required ?? field.required)) continue;
    if ((field.field_type ?? field.fieldType) === 'file') continue;
    const value = submitted[key];
    if (value == null || value === '') return { error: `Complete the required custom field “${field.label}”.` };
  }
  const schemaVersion = active.reduce((max, field) => Math.max(max, Number(field.schema_version ?? field.schemaVersion ?? 1)), 1);
  return { values: result, schemaVersion, requiredFiles };
}

export async function loadDynamicFieldDefinitions(connection, formKey) {
  const [rows] = await connection.execute(
    'SELECT field_key,label,field_type,is_required,options,schema_version,active FROM dynamic_field_definitions WHERE form_key=? ORDER BY field_key,schema_version LIMIT 200',
    [formKey],
  );
  return rows;
}
