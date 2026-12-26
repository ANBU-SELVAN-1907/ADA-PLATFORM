import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { statusMessage } from "./providers.mjs";
export function publicAddress(address) {
  const ip = ipaddr.process(address);
  return (
    ip.range() === "unicast" &&
    (ip.kind() === "ipv4" || ip.match(ipaddr.parse("2000::"), 3))
  );
}
export async function send({ url, headers, body }, signal) {
  const target = new URL(url);
  if (
    target.protocol !== "https:" ||
    target.port ||
    isIP(target.hostname) ||
    target.hash ||
    target.pathname.startsWith("//") ||
    target.username ||
    target.password ||
    !target.hostname.includes(".") ||
    target.hostname.endsWith(".internal") ||
    target.hostname.endsWith(".localhost") ||
    target.hostname.endsWith(".local") ||
    target.hostname.endsWith(".") ||
    target.hostname === process.env.VERCEL_PROJECT_PRODUCTION_URL
  )
    throw Error(
      "Use a public HTTPS endpoint on port 443, or a local HTTP gateway in your browser.",
    );
  const records = await lookup(target.hostname, {
    all: true,
    verbatim: false,
  }).catch(() => []);
  if (!records.length || records.some((r) => !publicAddress(r.address)))
    throw Error("The API hostname must resolve to a public address.");
  const { address, family } = records[0];
  // Pin the verified address, keep SNI and certificate verification, never follow redirects.
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: address,
        port: 443,
        servername: target.hostname,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        path: target.pathname + target.search,
        agent: false,
        method: body ? "POST" : "GET",
        headers: { ...headers, Host: target.hostname },
        signal,
        family,
      },
      (res) => {
        const status = res.statusCode;
        if (status !== 200) {
          res.destroy();
          reject(Object.assign(Error(statusMessage(status)), { status }));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          if ((size += chunk.length) > 3000000) {
            res.destroy();
            reject(Error("Provider response too large."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", () => reject(Error("Provider response interrupted.")));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()));
          } catch {
            reject(Error("Invalid provider response. Check the API base URL."));
          }
        });
      },
    );
    request.on("error", () =>
      reject(
        Error(
          signal.aborted
            ? "The provider request timed out."
            : "Unable to connect to the provider. Check the API base URL.",
        ),
      ),
    );
    request.end(body ? JSON.stringify(body) : undefined);
  });
}
