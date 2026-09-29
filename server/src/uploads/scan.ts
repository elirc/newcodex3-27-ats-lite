export type VirusScanResult = {
  status: "CLEAN" | "INFECTED" | "FAILED";
  result: string;
};

export async function enqueueVirusScan(storageKey: string): Promise<{ scanJobId: string }> {
  return { scanJobId: `scan_${Buffer.from(storageKey).toString("base64url").slice(0, 12)}` };
}

export function mapScannerWebhook(payload: { clean?: boolean; reason?: string }): VirusScanResult {
  if (payload.clean === true) return { status: "CLEAN", result: "No threats detected" };
  if (payload.clean === false) return { status: "INFECTED", result: payload.reason ?? "Threat detected" };
  return { status: "FAILED", result: payload.reason ?? "Scanner did not return a verdict" };
}
