/**
 * AWS: EC2 instances, their volumes and status checks, and AWS Backup jobs, read with an
 * IAM access key (read only: ec2:Describe*, backup:List*, sts:GetCallerIdentity).
 * Requests are signed with Signature V4 here, without the AWS SDK.
 */
import crypto from "crypto";
import { backupStatusOf } from "../shared.js";

const TIMEOUT_MS = 20_000;
const EC2_VERSION = "2016-11-15";

const sha256Hex = (data) => crypto.createHash("sha256").update(data, "utf8").digest("hex");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data, "utf8").digest();

/** RFC 3986 encoding, as Signature V4 wants it. */
export function awsEncode(value) {
  return encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function canonicalQuery(params) {
  return Object.keys(params)
    .sort()
    .map((k) => `${awsEncode(k)}=${awsEncode(params[k])}`)
    .join("&");
}

/**
 * Signature V4 headers for one request.
 * @param {{ method: string, host: string, path?: string, query?: Record<string,string>, body?: string,
 *   region: string, service: string, accessKeyId: string, secretAccessKey: string, now?: Date }} input
 */
export function signAwsRequest({
  method,
  host,
  path = "/",
  query = {},
  body = "",
  region,
  service,
  accessKeyId,
  secretAccessKey,
  now = new Date(),
}) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers = { host, "x-amz-date": amzDate };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((k) => `${k}:${headers[k]}\n`)
    .join("");
  const canonicalPath = path
    .split("/")
    .map((seg) => awsEncode(decodeURIComponent(seg)))
    .join("/");
  const canonicalRequest = [
    method,
    canonicalPath,
    canonicalQuery(query),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, date), region), service),
    "aws4_request",
  );
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign, "utf8")
    .digest("hex");
  return {
    "x-amz-date": amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

// ---------- minimal XML reader (EC2 / STS answers) ----------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === "#") {
      return String.fromCodePoint(
        e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
      );
    }
    return ENTITIES[e.toLowerCase()];
  });
}

/** Parse XML into { tag, children, text } nodes (attributes ignored). */
export function parseXml(xml) {
  const root = { tag: "#root", children: [], text: "" };
  const stack = [root];
  const re =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(String(xml || "")))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3]) {
      if (m[2] === "/") {
        if (stack.length > 1) stack.pop();
      } else {
        const node = { tag: m[3].replace(/^.*:/, ""), children: [], text: "" };
        top.children.push(node);
        if (m[4] !== "/") stack.push(node);
      }
    } else if (m[5] !== undefined) top.text += decodeEntities(m[5]);
  }
  return root;
}

export const xchild = (node, tag) => node?.children?.find((c) => c.tag === tag) || null;
export const xitems = (node, tag) => {
  const set = tag ? xchild(node, tag) : node;
  return set ? set.children.filter((c) => c.tag === "item") : [];
};
export const xtext = (node, ...path) => {
  let cur = node;
  for (const tag of path) cur = xchild(cur, tag);
  const t = cur?.text?.trim();
  return t ? t : null;
};
/** First node named `tag` anywhere below `node`. */
export function xfind(node, tag) {
  if (!node) return null;
  for (const c of node.children) {
    if (c.tag === tag) return c;
    const found = xfind(c, tag);
    if (found) return found;
  }
  return null;
}

// ---------- client ----------

export function createAwsClient({ accessKeyId, secretAccessKey, fetchImpl = fetch }) {
  async function call({
    method = "GET",
    host,
    path = "/",
    query = {},
    region,
    service,
    json = false,
  }) {
    const headers = signAwsRequest({
      method,
      host,
      path,
      query,
      region,
      service,
      accessKeyId,
      secretAccessKey,
    });
    const qs = canonicalQuery(query);
    const url = `https://${host}${path}${qs ? `?${qs}` : ""}`;
    let res;
    try {
      res = await fetchImpl(url, { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const err = new Error(`${host} unreachable: ${error?.message || error}`);
      err.code = "UNREACHABLE";
      throw err;
    }
    const text = await res.text();
    if (!res.ok) {
      let code = null;
      let message = null;
      if (json) {
        try {
          const body = JSON.parse(text);
          code = body.__type || body.code || res.headers.get?.("x-amzn-errortype") || null;
          message = body.message || body.Message || null;
        } catch {
          /* not JSON */
        }
      } else {
        const doc = parseXml(text);
        code = xtext(xfind(doc, "Error"), "Code");
        message = xtext(xfind(doc, "Error"), "Message");
      }
      const err = new Error(
        `${service} ${res.status}: ${code || ""}${message ? ` - ${message}` : ""}`.trim(),
      );
      err.status = res.status;
      err.awsCode = code ? String(code).split(":")[0] : null;
      throw err;
    }
    return json ? (text ? JSON.parse(text) : {}) : parseXml(text);
  }

  return {
    ec2(region, action, params = {}) {
      return call({
        host: `ec2.${region}.amazonaws.com`,
        query: { Action: action, Version: EC2_VERSION, ...params },
        region,
        service: "ec2",
      });
    },
    sts() {
      return call({
        host: "sts.amazonaws.com",
        query: { Action: "GetCallerIdentity", Version: "2011-06-15" },
        region: "us-east-1",
        service: "sts",
      });
    },
    backup(region, path, query = {}) {
      return call({
        host: `backup.${region}.amazonaws.com`,
        path,
        query,
        region,
        service: "backup",
        json: true,
      });
    },
  };
}

async function ec2All(client, region, action, params, setTag) {
  const out = [];
  let token = null;
  for (let page = 0; page < 20; page += 1) {
    const doc = await client.ec2(region, action, {
      ...params,
      ...(token ? { NextToken: token } : {}),
    });
    const response = doc.children[0];
    out.push(...xitems(response, setTag));
    token = xtext(response, "nextToken");
    if (!token) break;
  }
  return out;
}

async function backupAll(client, region, path, query, key) {
  const out = [];
  let token = null;
  for (let page = 0; page < 20; page += 1) {
    const body = await client.backup(region, path, {
      ...query,
      ...(token ? { nextToken: token } : {}),
    });
    out.push(...(body[key] || []));
    token = body.NextToken || null;
    if (!token) break;
  }
  return out;
}

const epochToIso = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v * 1000 : Date.parse(v);
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
};

function osLabel(platformDetails, platform) {
  const p = String(platformDetails || "").trim();
  if (!p) return platform === "windows" ? "Windows" : "Linux";
  if (p === "Linux/UNIX") return "Linux";
  return p;
}

const STATE = { running: "running", stopped: "stopped", stopping: "stopped", pending: "other" };

export async function testAws(credentials) {
  const client = createAwsClient(credentials);
  const doc = await client.sts();
  return {
    account: xtext(xfind(doc, "GetCallerIdentityResult"), "Account"),
    arn: xtext(xfind(doc, "GetCallerIdentityResult"), "Arn"),
  };
}

/** Normalised inventory (see shared.js) of every region of an AWS account. */
export async function readAwsInventory({
  connection,
  credentials,
  now = Date.now(),
  clientFactory = createAwsClient,
}) {
  const client = clientFactory(credentials);
  const warnings = [];
  const guests = [];
  let account = null;
  try {
    const doc = await client.sts();
    account = xtext(xfind(doc, "GetCallerIdentityResult"), "Account");
  } catch (error) {
    if (
      error.status === 403 ||
      error.awsCode === "InvalidClientTokenId" ||
      error.awsCode === "SignatureDoesNotMatch"
    )
      throw error;
    warnings.push(`sts: ${error.message}`);
  }

  for (const region of connection.config.regions || []) {
    let instances;
    try {
      const reservations = await ec2All(
        client,
        region,
        "DescribeInstances",
        { MaxResults: "1000" },
        "reservationSet",
      );
      instances = reservations.flatMap((r) => xitems(r, "instancesSet"));
    } catch (error) {
      if (error.code === "UNREACHABLE" || error.status === 401) throw error;
      warnings.push(`${region}: ${error.message}`);
      continue;
    }
    instances = instances.filter(
      (i) => !["terminated", "shutting-down"].includes(xtext(i, "instanceState", "name")),
    );
    if (!instances.length) continue;

    const volumeSize = new Map();
    try {
      for (const v of await ec2All(
        client,
        region,
        "DescribeVolumes",
        { MaxResults: "1000" },
        "volumeSet",
      )) {
        const size = Number(xtext(v, "size")) || 0;
        for (const a of xitems(v, "attachmentSet")) {
          const id = xtext(a, "instanceId");
          if (id) volumeSize.set(id, (volumeSize.get(id) || 0) + size);
        }
      }
    } catch (error) {
      warnings.push(`${region} volumes: ${error.message}`);
    }

    const typeInfo = new Map();
    const types = [...new Set(instances.map((i) => xtext(i, "instanceType")).filter(Boolean))];
    for (let i = 0; i < types.length; i += 50) {
      const params = {};
      types.slice(i, i + 50).forEach((t, n) => {
        params[`InstanceType.${n + 1}`] = t;
      });
      try {
        const doc = await client.ec2(region, "DescribeInstanceTypes", params);
        for (const it of xitems(doc.children[0], "instanceTypeSet")) {
          typeInfo.set(xtext(it, "instanceType"), {
            vcpu: Number(xtext(it, "vCpuInfo", "defaultVCpus")) || null,
            memMiB: Number(xtext(it, "memoryInfo", "sizeInMiB")) || null,
          });
        }
      } catch (error) {
        warnings.push(`${region} instance types: ${error.message}`);
      }
    }

    const checks = new Map();
    try {
      for (const s of await ec2All(
        client,
        region,
        "DescribeInstanceStatus",
        { MaxResults: "1000" },
        "instanceStatusSet",
      )) {
        checks.set(xtext(s, "instanceId"), {
          system: xtext(s, "systemStatus", "status"),
          instance: xtext(s, "instanceStatus", "status"),
        });
      }
    } catch (error) {
      warnings.push(`${region} status checks: ${error.message}`);
    }

    // AWS Backup: protected resources and the jobs of the last 30 days.
    let protectedAt = null;
    const lastFailed = new Map();
    try {
      protectedAt = new Map();
      for (const r of await backupAll(
        client,
        region,
        "/resources/",
        { maxResults: "1000" },
        "Results",
      )) {
        const id = String(r.ResourceArn || "")
          .split("/")
          .pop();
        if (id) protectedAt.set(id, epochToIso(r.LastBackupTime));
      }
      const since = new Date(now - 30 * 86_400_000).toISOString();
      for (const j of await backupAll(
        client,
        region,
        "/backup-jobs/",
        { createdAfter: since, maxResults: "1000", resourceType: "EC2" },
        "BackupJobs",
      )) {
        const id = String(j.ResourceArn || "")
          .split("/")
          .pop();
        if (!id) continue;
        const at = epochToIso(j.CompletionDate) || epochToIso(j.CreationDate);
        if (!protectedAt.has(id)) protectedAt.set(id, null);
        if (["FAILED", "ABORTED", "EXPIRED"].includes(j.State)) {
          const prev = lastFailed.get(id);
          if (!prev || at > prev.at) lastFailed.set(id, { at, error: j.StatusMessage || j.State });
        } else if (
          j.State === "COMPLETED" &&
          at &&
          (!protectedAt.get(id) || at > protectedAt.get(id))
        ) {
          protectedAt.set(id, at);
        }
      }
    } catch (error) {
      protectedAt = null;
      warnings.push(`${region} AWS Backup: ${error.message}`);
    }

    for (const i of instances) {
      const id = xtext(i, "instanceId");
      const tags = Object.fromEntries(
        xitems(i, "tagSet").map((t) => [xtext(t, "key"), xtext(t, "value")]),
      );
      const state = xtext(i, "instanceState", "name");
      const type = xtext(i, "instanceType");
      const info = typeInfo.get(type) || {};
      const cores = Number(xtext(i, "cpuOptions", "coreCount")) || 0;
      const threads = Number(xtext(i, "cpuOptions", "threadsPerCore")) || 1;
      const chk = checks.get(id);
      let health = "ok";
      let healthDetail = null;
      if (chk && (chk.system === "impaired" || chk.instance === "impaired")) {
        health = "critical";
        healthDetail = `Status checks failed (system: ${chk.system}, instance: ${chk.instance})`;
      }
      const lastBackupAt = protectedAt ? protectedAt.get(id) || null : null;
      const failed = lastFailed.get(id) || null;
      const covered = protectedAt ? protectedAt.has(id) : false;
      guests.push({
        ref: `aws:${connection.id}:vm:${id}`,
        id,
        name: tags.Name || id,
        kind: "ec2",
        status: STATE[state] || "other",
        statusLabel: state,
        location: xtext(i, "placement", "availabilityZone") || region,
        ip: xtext(i, "privateIpAddress"),
        publicIp: xtext(i, "ipAddress"),
        os: osLabel(xtext(i, "platformDetails"), xtext(i, "platform")),
        vcpu: info.vcpu || (cores ? cores * threads : null),
        memBytes: info.memMiB ? info.memMiB * 1024 * 1024 : null,
        diskBytes: volumeSize.get(id) ? volumeSize.get(id) * 1024 ** 3 : null,
        instanceType: type,
        health,
        healthDetail,
        backupCovered: protectedAt ? covered : null,
        lastBackupAt,
        lastBackupError: failed?.error || null,
        backupStatus: protectedAt
          ? backupStatusOf({
              covered,
              lastBackupAt,
              lastFailedAt: failed?.at || null,
              maxAgeHours: connection.backupMaxAgeHours,
              now,
            })
          : null,
        checkpoints: null,
      });
    }
  }
  return {
    provider: "aws",
    account: account ? { id: account, label: `AWS ${account}` } : null,
    hosts: [],
    guests,
    storages: [],
    warnings,
    readAt: new Date(now).toISOString(),
  };
}
