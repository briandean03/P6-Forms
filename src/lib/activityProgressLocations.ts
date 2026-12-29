export const AREA_TYPE_COLUMN = { key: "area_type", label: "Area Type" };

export function isActivityLocationColumn(key: string, label: string): boolean {
  const normalize = (text: string) => text.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const isLocation = (text: string) => /^(?:dgt_)?(?:area_type(?:_(?:name|label|code))?|location_name)$/.test(normalize(text));
  return isLocation(key) || isLocation(label);
}

function nonemptyText(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

export function areaTypeNames(content: Record<string, unknown>) {
  const filter = content.area_type_filter as { options?: unknown } | undefined;
  const options = Array.isArray(filter?.options) ? filter.options : [];
  const labels = new Map<string, string>();
  for (const option of options) {
    const code = nonemptyText(option?.value)?.toUpperCase();
    const label = nonemptyText(option?.label);
    if (code && label && label.toUpperCase() !== code) labels.set(code, label);
  }

  return (row: Record<string, unknown>): string => {
    const name = nonemptyText(row.location_name) ?? nonemptyText(row.area_type_name)
      ?? nonemptyText(row.dgt_area_type_name)
      ?? nonemptyText(row.area_type_label) ?? nonemptyText(row.dgt_area_type_label);
    if (name) return name;

    const codes = nonemptyText(row.area_type_code) ?? nonemptyText(row.dgt_area_type_code)
      ?? nonemptyText(row.dgt_area_type) ?? nonemptyText(row.area_type);
    return [...new Set(codes?.split(',').map(code => labels.get(code.trim().toUpperCase())).filter(Boolean))]
      .join(', ') || 'Location unavailable';
  };
}
