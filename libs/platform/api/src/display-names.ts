/** Case-, width-, and spacing-insensitive form used only to compare names within one community. */
export function comparableDisplayName(name: string) {
  return name.trim().replace(/\s+/g, " ").normalize("NFKC").toLocaleLowerCase("en");
}
