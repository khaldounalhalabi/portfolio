import type { PoolConfig } from "pg";

export function acquisitionConnection(
  connectionString: string,
  certificate?: string,
): PoolConfig {
  const ca = certificate?.trim().replaceAll("\\n", "\n");
  if (!ca) return { connectionString };

  // node-postgres lets TLS parameters in the URL override the ssl object.
  const parameters = new URL(connectionString).searchParams;
  if (Array.from(parameters.keys()).some((key) => key.startsWith("ssl"))) {
    throw new Error(
      "Use a database URL without SSL parameters with the Acquisition CA",
    );
  }

  return { connectionString, ssl: { ca, rejectUnauthorized: true } };
}
