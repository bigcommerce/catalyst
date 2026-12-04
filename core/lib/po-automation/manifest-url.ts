// The URL of the PO Automation widget's build manifest. It is set per environment; there is no default,
// so the chat stays off until it is configured. A blank value counts as unset.
export const getManifestUrl = (
  value: string | undefined = process.env.PO_AUTOMATION_WIDGET_MANIFEST_URL,
): string | undefined => value?.trim() || undefined;
