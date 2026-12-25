// Shared browser transport. A failed request must not modify the current icon.
export async function convertSvg(svg: string, actions: string[]): Promise<string> {
  const params = new URLSearchParams({ actions: actions.join(",") });
  const response = await fetch(`/api/convert-svg?${params}`, {
    method: "POST",
    headers: { "Content-Type": "image/svg+xml" },
    body: svg,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message ?? `SVG processing failed (${response.status}).`);
  }
  return response.text();
}
