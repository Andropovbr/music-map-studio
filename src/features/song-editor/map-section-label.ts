export function mapSectionLabel(name: string, sectionIndex: number): string {
  const ordinal = `Seção ${sectionIndex + 1}`
  return name.trim() === '' ? `${ordinal} sem nome` : `${ordinal} (${name})`
}
