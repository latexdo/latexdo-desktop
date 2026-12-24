import { replaceLiveText } from "../collaborations/liveText.mjs";
import { isReviewDataPath } from "../collaborations/reviewData.mjs";
import { readReviewDocument, writeReviewDocument } from "./reviewDocument.js";
/*
 * End-to-end encryption between this app and LatexDo's always-on server.
 *
 * Every request and live connection to that server passes through here. The
 * rest of the app keeps speaking the plain collaboration API (text in, text
 * out; the y-websocket protocol for live editing); this layer seals what goes
 * out and opens what comes back, so the server only ever holds ciphertext:
 *
 * - text files: a log of encrypted Yjs updates, merged here;
 * - binary files: one encrypted blob each;
 * - live edits and cursors: encrypted before they leave this computer;
 * - discussion messages (text and mentions);
 * - the project's name and people's names.
 *
 * File paths stay readable to the server (it manages the tree) and so do the
 * roles, timestamps and sizes it needs to enforce access and limits.
 */

import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import {
  decryptBytes,
  decryptString,
  encryptBytes,
  encryptString,
  isEncryptedString,
  newProjectKey,
} from "./collabCrypto.js";
import type { ProjectKeyStore } from "./collabKeys.js";

export interface E2eeResponse {
  status: number;
  statusText: string;
  text: string;
}

export interface E2eeSocketHandlers {
  onOpen: () => void;
  onMessage: (data: Uint8Array) => void;
  onClose: (code: number, reason: string) => void;
  onError: () => void;
  /** A text message, which only answers a ping. */
  onText?: () => void;
}

export interface E2eeSocket {
  send: (data: Uint8Array) => void;
  sendText?: (text: string) => void;
  close: (code?: number, reason?: string) => void;
}

/** The plain connection to the server, provided by the collaboration bridge. */
export interface RawTransport {
  request(
    path: string,
    method: string,
    headers: Record<string, string>,
    body: string | undefined,
    timeoutMs: number,
  ): Promise<E2eeResponse>;
  openSocket(pathAndQuery: string, handlers: E2eeSocketHandlers): Promise<E2eeSocket>;
}

const messageSync = 0;
const messageAwareness = 1;
const messageProjectPresence = 4;
const messageProjectChanged = 5;
const messageJoinRequests = 6;
const messageDiscussion = 7;
const messageUpdate = 10;
const messageLog = 11;
/** Asks the server to confirm that it stored every update sent before. */
const messageStored = 13;
/** A quiet connection is checked this often, and is dead without an answer. */
const pingEveryMs = 30_000;
const pingTimeoutMs = 15_000;
const messageCursor = 12;

/** Live edits are sealed and sent in small batches (fewer messages, same result). */
const sendBatchMs = 250;
/** A file whose log is longer than this is compacted into one snapshot. */
const compactAfterEntries = 40;

const shareTokenPattern = /^p([0-9a-f]{32})_[A-Za-z0-9_-]{43}$/;
const projectIdPattern = /^project_[0-9a-f]{32}$/;

export function projectIdFromShareToken(token: string): string | null {
  const match = shareTokenPattern.exec(token);
  return match ? `project_${match[1]}` : null;
}

function projectIdForPath(path: string): string | null {
  const project = /^\/api\/projects\/([^/?]+)/.exec(path)?.[1];
  if (project) {
    const id = decodeURIComponent(project);
    return projectIdPattern.test(id) ? id : null;
  }
  const token = /^\/api\/shares\/([^/?]+)/.exec(path)?.[1];
  return token ? projectIdFromShareToken(decodeURIComponent(token)) : null;
}

function reply(status: number, body?: unknown): E2eeResponse {
  return {
    status,
    statusText: "",
    text: body === undefined ? "" : JSON.stringify(body),
  };
}

function bytesFromBase64(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"));
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** What a sealed discussion message carries, bound to where it belongs. */
interface SealedMessage {
  v: 1;
  id: string;
  from: string;
  to: string | null;
  body: string;
  mentions: string[];
}

/** One person's reaction, bound to the message and the person. */
interface SealedReaction {
  v: 1;
  id: string;
  from: string;
  emoji: string;
}

const maxReactionChars = 16;

/** One change in the project history, bound to its author. */
interface SealedHistoryChange {
  v: 1;
  from: string;
  change: unknown;
}

const undecryptableMessage = "This message could not be decrypted.";

class KeyMissingError extends Error {
  constructor() {
    super(
      "This shared project's encryption key is not on this computer. Open it again from its invite.",
    );
  }
}

/** One open document: the editor on one side, the server on the other. */
interface LiveSession {
  projectId: string;
  path: string;
  doc: Y.Doc;
  /** Applies a change made here (e.g. a save) and sends it everywhere. */
  applyLocal: (update: (doc: Y.Doc) => void) => void;
}

export class CloudE2ee {
  /** One ciphertext per name and project, reused so the server sees no churn. */
  private readonly sealedNames = new Map<string, string>();
  private readonly sessions = new Set<LiveSession>();

  constructor(
    private readonly keys: ProjectKeyStore,
    private readonly transport: RawTransport,
  ) {}

  private async key(projectId: string): Promise<string> {
    const key = await this.keys.get(projectId);
    if (!key) throw new KeyMissingError();
    return key;
  }

  /** Remembers the key an invite carried (the server never sees it). */
  async rememberInviteKey(token: string, key: string | undefined): Promise<void> {
    const projectId = projectIdFromShareToken(token);
    if (projectId && key) await this.keys.set(projectId, key);
  }

  async inviteKey(token: string): Promise<string | null> {
    const projectId = projectIdFromShareToken(token);
    return projectId ? this.keys.get(projectId) : null;
  }

  private async sealName(key: string, name: string): Promise<string> {
    const cacheKey = `${key}\n${name}`;
    let sealed = this.sealedNames.get(cacheKey);
    if (!sealed) {
      sealed = await encryptString(key, "", "name", name);
      this.sealedNames.set(cacheKey, sealed);
    }
    return sealed;
  }

  private async openName(key: string | null, value: unknown): Promise<unknown> {
    if (!key || !isEncryptedString(value)) return value;
    try {
      return await decryptString(key, "", "name", value);
    } catch {
      return "Unknown";
    }
  }

  /** Decrypts every name in a response (projects, people, presence). */
  private async openNames(value: unknown, key: string | null): Promise<unknown> {
    if (Array.isArray(value)) {
      return Promise.all(value.map((item) => this.openNames(item, key)));
    }
    if (!value || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    // An owned-project listing carries each project's own name.
    const ownKey =
      typeof record.id === "string" && projectIdPattern.test(record.id)
        ? ((await this.keys.get(record.id)) ?? key)
        : key;
    const out: Record<string, unknown> = {};
    for (const [field, item] of Object.entries(record)) {
      out[field] =
        field === "name" || field === "projectName"
          ? await this.openName(ownKey, item)
          : await this.openNames(item, ownKey);
    }
    return out;
  }

  /**
   * Opens one discussion message. A body sealed for another message, sender
   * or conversation (moved by the server) is refused like a damaged one.
   */
  private async openMessage(
    key: string,
    projectId: string,
    value: unknown,
  ): Promise<unknown> {
    if (!value || typeof value !== "object") return value;
    const opened = (await this.openNames(value, key)) as Record<string, unknown>;
    const reactions = await this.openReactions(key, projectId, opened);
    const message = { ...opened };
    if (reactions) message.reactions = reactions;
    else delete message.reactions;
    // Deleted by an admin: nothing is left to decrypt.
    if (typeof message.deletedAt === "number") {
      return { ...message, body: "", mentions: [] };
    }
    try {
      const sealed = JSON.parse(
        await decryptString(key, projectId, "message", String(message.body)),
      ) as Partial<SealedMessage>;
      if (
        sealed.v !== 1 ||
        sealed.id !== message.id ||
        sealed.from !== message.from ||
        (sealed.to ?? null) !== (message.to ?? null) ||
        typeof sealed.body !== "string"
      ) {
        throw new Error("Message does not belong here.");
      }
      return {
        ...message,
        body: sealed.body,
        mentions: Array.isArray(sealed.mentions)
          ? sealed.mentions.filter((item) => typeof item === "string")
          : [],
      };
    } catch {
      return {
        ...message,
        body: undecryptableMessage,
        mentions: [],
        undecryptable: true,
      };
    }
  }

  /**
   * Opens each person's reaction. One sealed for another message or person
   * (moved by the server) or damaged is dropped.
   */
  private async openReactions(
    key: string,
    projectId: string,
    message: Record<string, unknown>,
  ): Promise<Record<string, string> | null> {
    const raw = message.reactions;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const opened: Record<string, string> = {};
    for (const [clientId, value] of Object.entries(raw as Record<string, unknown>)) {
      try {
        const sealed = JSON.parse(
          await decryptString(key, projectId, "reaction", String(value)),
        ) as Partial<SealedReaction>;
        if (
          sealed.v === 1 &&
          sealed.id === message.id &&
          sealed.from === clientId &&
          typeof sealed.emoji === "string" &&
          sealed.emoji &&
          sealed.emoji.length <= maxReactionChars
        ) {
          opened[clientId] = sealed.emoji;
        }
      } catch {
        // A damaged reaction is left out.
      }
    }
    return Object.keys(opened).length ? opened : null;
  }

  private async withSealedName(
    headers: Record<string, string>,
    key: string,
  ): Promise<Record<string, string>> {
    const name = headers["x-latexdo-client-name"];
    return name && !isEncryptedString(name)
      ? { ...headers, "x-latexdo-client-name": await this.sealName(key, name) }
      : headers;
  }

  private async docFromEntries(
    key: string,
    projectId: string,
    entries: string[],
  ): Promise<Y.Doc> {
    const doc = new Y.Doc();
    for (const entry of entries) {
      try {
        Y.applyUpdate(
          doc,
          await decryptBytes(key, projectId, "text", bytesFromBase64(entry)),
          "server",
        );
      } catch {
        // Data this key did not seal (or damaged) is ignored, never trusted.
      }
    }
    return doc;
  }

  private liveSession(projectId: string, path: string): LiveSession | undefined {
    for (const session of this.sessions) {
      if (session.projectId === projectId && session.path === path) return session;
    }
    return undefined;
  }

  // --- HTTP ------------------------------------------------------------------

  async request(
    path: string,
    method: string,
    headers: Record<string, string>,
    body: string | undefined,
    timeoutMs: number,
  ): Promise<E2eeResponse> {
    try {
      return await this.handle(path, method, headers, body, timeoutMs);
    } catch (error) {
      if (error instanceof KeyMissingError) return reply(403, { error: error.message });
      throw error;
    }
  }

  private async handle(
    path: string,
    method: string,
    headers: Record<string, string>,
    body: string | undefined,
    timeoutMs: number,
  ): Promise<E2eeResponse> {
    const send = (
      nextPath: string,
      nextMethod: string,
      nextHeaders: Record<string, string>,
      nextBody?: string,
    ) => this.transport.request(nextPath, nextMethod, nextHeaders, nextBody, timeoutMs);
    const [pathname, query = ""] = path.split("?");
    const params = new URLSearchParams(query);

    // A new project: its key is made here and never leaves this computer.
    if (pathname === "/api/projects" && method === "POST") {
      const key = newProjectKey();
      const parsed = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      const name =
        typeof parsed.folderName === "string"
          ? parsed.folderName
          : String(parsed.name ?? "");
      const sealedBody = JSON.stringify({
        folderName: await this.sealName(key, name || "Shared project"),
      });
      const response = await send(
        path,
        method,
        await this.withSealedName(headers, key),
        sealedBody,
      );
      if (response.status !== 200) return response;
      const project = JSON.parse(response.text) as Record<string, unknown>;
      if (typeof project.id !== "string" || !projectIdPattern.test(project.id)) {
        return reply(502, { error: "The collaboration server answered unexpectedly." });
      }
      await this.keys.set(project.id, key);
      return reply(200, await this.openNames(project, key));
    }

    if (pathname === "/api/projects" && method === "GET") {
      const response = await send(path, method, headers, body);
      if (response.status !== 200) return response;
      return reply(200, await this.openNames(JSON.parse(response.text), null));
    }

    const projectId = projectIdForPath(pathname ?? "");
    if (!projectId) return send(path, method, headers, body);
    // Removing owned ciphertext requires server-side ownership, not the key
    // needed to read it. An owner can clean up a copy even after losing its key.
    if (pathname === `/api/projects/${projectId}` && method === "DELETE") {
      return send(path, method, headers, body);
    }
    const key = await this.key(projectId);
    const sealedHeaders = await this.withSealedName(headers, key);
    const filePath = params.get("path") ?? "";
    const projectBase = `/api/projects/${encodeURIComponent(projectId)}`;

    if (pathname?.endsWith("/files/content")) {
      const live = this.liveSession(projectId, filePath);
      if (method === "GET") {
        if (live)
          return reply(200, {
            content: isReviewDataPath(filePath)
              ? readReviewDocument(live.doc)
              : live.doc.getText("content").toString(),
          });
        const log = await send(
          `${projectBase}/files/log?${params}`,
          "GET",
          sealedHeaders,
        );
        if (log.status === 404) return log;
        if (log.status !== 200) return log;
        const doc = await this.docFromEntries(
          key,
          projectId,
          (JSON.parse(log.text) as { entries: string[] }).entries,
        );
        return reply(200, {
          content: isReviewDataPath(filePath)
            ? readReviewDocument(doc)
            : doc.getText("content").toString(),
        });
      }
      if (method === "PUT") {
        const content = (JSON.parse(body ?? "{}") as { content?: unknown }).content;
        if (typeof content !== "string") {
          return reply(400, { error: "File content must be a string." });
        }
        const replace = (doc: Y.Doc) => {
          if (isReviewDataPath(filePath)) return writeReviewDocument(doc, content);
          replaceLiveText(doc.getText("content"), content, "http");
        };
        if (live) {
          live.applyLocal(replace);
          return reply(204);
        }
        const log = await send(
          `${projectBase}/files/log?${params}`,
          "GET",
          sealedHeaders,
        );
        // Only a missing file is new. Writing the whole text without the history
        // the server could not send now would repeat it in the document.
        if (log.status !== 200 && log.status !== 404) return log;
        const doc =
          log.status === 200
            ? await this.docFromEntries(
                key,
                projectId,
                (JSON.parse(log.text) as { entries: string[] }).entries,
              )
            : new Y.Doc();
        const before = Y.encodeStateVector(doc);
        replace(doc);
        const update = Y.encodeStateAsUpdate(doc, before);
        const response = await send(
          `${projectBase}/files/log?${params}`,
          "POST",
          sealedHeaders,
          JSON.stringify({
            data: base64(await encryptBytes(key, projectId, "text", update)),
          }),
        );
        return response.status === 200 ? reply(204) : response;
      }
    }

    if (pathname?.endsWith("/files/binary")) {
      if (method === "GET") {
        const response = await send(path, method, sealedHeaders);
        if (response.status !== 200) {
          // A text file asked for as bytes (e.g. an SVG figure).
          if (response.status === 400) {
            const text = await this.handle(
              `${projectBase}/files/content?${params}`,
              "GET",
              headers,
              undefined,
              timeoutMs,
            );
            if (text.status !== 200) return text;
            const content = (JSON.parse(text.text) as { content: string }).content;
            return reply(200, {
              base64: Buffer.from(content, "utf8").toString("base64"),
            });
          }
          return response;
        }
        const sealed = (JSON.parse(response.text) as { base64: string }).base64;
        try {
          const plain = await decryptBytes(
            key,
            projectId,
            "file",
            bytesFromBase64(sealed),
          );
          return reply(200, { base64: base64(plain) });
        } catch {
          return reply(422, { error: "This file could not be decrypted." });
        }
      }
      if (method === "PUT") {
        const plain = (JSON.parse(body ?? "{}") as { base64?: unknown }).base64;
        if (typeof plain !== "string")
          return reply(400, { error: "Missing file data." });
        const sealed = await encryptBytes(
          key,
          projectId,
          "file",
          bytesFromBase64(plain),
        );
        return send(
          path,
          method,
          sealedHeaders,
          JSON.stringify({ base64: base64(sealed) }),
        );
      }
    }

    if (pathname === `${projectBase}/history`) {
      if (method === "POST") {
        const input = JSON.parse(body ?? "{}") as { entries?: unknown };
        const changes = Array.isArray(input.entries) ? input.entries : [];
        const from = headers["x-latexdo-client"] ?? "";
        // Only the author, the time and the size are visible to the server.
        const entries = await Promise.all(
          changes.map(async (change) => ({
            data: await encryptString(
              key,
              projectId,
              "history",
              JSON.stringify({ v: 1, from, change } satisfies SealedHistoryChange),
            ),
          })),
        );
        return send(path, method, sealedHeaders, JSON.stringify({ entries }));
      }
      if (method === "GET") {
        const response = await send(path, method, sealedHeaders);
        if (response.status !== 200) return response;
        const page = JSON.parse(response.text) as {
          entries?: Array<{ seq: number; at: number; from: string; data: string }>;
          hasMore?: boolean;
        };
        const raw = page.entries ?? [];
        const entries = [];
        for (const entry of raw) {
          try {
            const sealed = JSON.parse(
              await decryptString(key, projectId, "history", entry.data),
            ) as Partial<SealedHistoryChange>;
            // A change moved to another author by the server is refused.
            if (sealed.v !== 1 || sealed.from !== entry.from || !sealed.change)
              continue;
            entries.push({
              seq: entry.seq,
              at: entry.at,
              from: entry.from,
              change: sealed.change,
            });
          } catch {
            // Damaged or from another project: left out.
          }
        }
        return reply(200, {
          entries,
          hasMore: page.hasMore === true,
          cursor: raw.length ? Math.min(...raw.map((entry) => entry.seq)) : null,
        });
      }
    }

    if (pathname === `${projectBase}/discussion`) {
      if (method === "POST") {
        const input = JSON.parse(body ?? "{}") as Record<string, unknown>;
        const openResult = async (response: E2eeResponse): Promise<E2eeResponse> => {
          if (response.status !== 200) return response;
          const result = JSON.parse(response.text) as { message?: unknown };
          return reply(200, {
            ...((await this.openNames(result, key)) as Record<string, unknown>),
            message: await this.openMessage(key, projectId, result.message),
          });
        };
        if (input.delete === true) {
          return openResult(
            await send(
              path,
              method,
              sealedHeaders,
              JSON.stringify({ id: String(input.id ?? ""), delete: true }),
            ),
          );
        }
        if (input.react === true) {
          const id = String(input.id ?? "");
          const emoji = typeof input.reaction === "string" ? input.reaction : null;
          if (emoji !== null && (!emoji || emoji.length > maxReactionChars)) {
            return reply(400, { error: "Invalid reaction." });
          }
          const sealed: SealedReaction | null =
            emoji === null
              ? null
              : { v: 1, id, from: headers["x-latexdo-client"] ?? "", emoji };
          // The emoji travels sealed: the server only stores an opaque value.
          return openResult(
            await send(
              path,
              method,
              sealedHeaders,
              JSON.stringify({
                id,
                react: true,
                reaction: sealed
                  ? await encryptString(
                      key,
                      projectId,
                      "reaction",
                      JSON.stringify(sealed),
                    )
                  : null,
              }),
            ),
          );
        }
        const to = typeof input.to === "string" ? input.to : null;
        const sealed: SealedMessage = {
          v: 1,
          id: String(input.id ?? ""),
          from: headers["x-latexdo-client"] ?? "",
          to,
          body: typeof input.body === "string" ? input.body : "",
          mentions: Array.isArray(input.mentions)
            ? input.mentions.filter((item): item is string => typeof item === "string")
            : [],
        };
        if (!sealed.body.trim()) {
          return reply(400, { error: "A message cannot be empty." });
        }
        const response = await send(
          path,
          method,
          sealedHeaders,
          JSON.stringify({
            id: input.id,
            ...(input.edit === true
              ? { edit: true, expectedRevision: input.expectedRevision }
              : {}),
            to,
            replyTo: input.replyTo ?? null,
            // Mentions travel inside the sealed body: the server never learns them.
            mentions: [],
            body: await encryptString(
              key,
              projectId,
              "message",
              JSON.stringify(sealed),
            ),
          }),
        );
        return openResult(response);
      }
      if (method === "GET") {
        const response = await send(path, method, sealedHeaders);
        if (response.status !== 200) return response;
        const page = (await this.openNames(JSON.parse(response.text), key)) as {
          messages?: unknown[];
        };
        return reply(200, {
          ...page,
          messages: await Promise.all(
            (page.messages ?? []).map((message) =>
              this.openMessage(key, projectId, message),
            ),
          ),
        });
      }
    }

    if (pathname?.endsWith("/files/bundle") && method === "GET") {
      const response = await send(path, method, sealedHeaders);
      if (response.status !== 200) return response;
      const bundle = JSON.parse(response.text) as {
        revision?: number;
        files: Array<{ relativePath: string; entries?: string[]; base64?: string }>;
      };
      const files = [];
      for (const file of bundle.files) {
        if (file.entries) {
          const live = this.liveSession(projectId, file.relativePath);
          const doc =
            live?.doc ?? (await this.docFromEntries(key, projectId, file.entries));
          files.push({
            relativePath: file.relativePath,
            content: isReviewDataPath(file.relativePath)
              ? readReviewDocument(doc)
              : doc.getText("content").toString(),
          });
        } else if (typeof file.base64 === "string") {
          try {
            const plain = await decryptBytes(
              key,
              projectId,
              "file",
              bytesFromBase64(file.base64),
            );
            files.push({ relativePath: file.relativePath, base64: base64(plain) });
          } catch {
            // Skip a file that cannot be decrypted rather than compile garbage.
          }
        }
      }
      return reply(200, { revision: bundle.revision, files });
    }

    const response = await send(path, method, sealedHeaders, body);
    if (!response.text || response.status === 204) return response;
    try {
      return {
        ...response,
        text: JSON.stringify(await this.openNames(JSON.parse(response.text), key)),
      };
    } catch {
      return response;
    }
  }

  // --- Live editing ------------------------------------------------------------

  async openSocket(
    pathAndQuery: string,
    handlers: E2eeSocketHandlers,
  ): Promise<E2eeSocket> {
    const [pathname, query = ""] = pathAndQuery.split("?");
    const params = new URLSearchParams(query);
    const projectId = projectIdForPath(pathname ?? "");
    const filePath = params.get("path") ?? "";
    if (!projectId || !filePath)
      throw new Error("Invalid collaboration socket request.");
    const key = await this.key(projectId);
    const name = params.get("name");
    if (name && !isEncryptedString(name))
      params.set("name", await this.sealName(key, name));

    const doc = new Y.Doc();
    let server: E2eeSocket | null = null;
    let ready = false;
    let closed = false;
    let canEdit = false;
    let outbox: Uint8Array[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const toEditor: Uint8Array[] = [];
    /** An older server confirms nothing: then a sent edit counts as saved. */
    let confirms = false;
    let unconfirmed = false;
    let lastConfirmation = 0;
    const waiting: { id: number; answer: () => void }[] = [];
    let pingTimer: ReturnType<typeof setTimeout> | null = null;
    let lastReceived = 0;
    /** Sealing takes a moment, and a confirmation must not overtake an edit. */
    let sending: Promise<void> = Promise.resolve();
    let sealing = 0;

    const sendToEditor = (message: Uint8Array) => {
      if (closed) return;
      if (ready) handlers.onMessage(message);
      else toEditor.push(message);
    };

    const flush = (): Promise<void> => {
      flushTimer = null;
      sealing += 1;
      const sent = sending.then(sendOutbox).finally(() => {
        sealing -= 1;
      });
      sending = sent.catch(() => undefined);
      return sent;
    };

    const sendOutbox = async () => {
      if (!outbox.length || !server || !canEdit) {
        outbox = [];
        return;
      }
      const update = Y.mergeUpdates(outbox);
      outbox = [];
      const connection = server;
      const sealed = await encryptBytes(key, projectId, "text", update);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, messageUpdate);
      encoding.writeVarUint8Array(encoder, sealed);
      connection.send(encoding.toUint8Array(encoder));
    };

    doc.on("update", (update: Uint8Array, origin: unknown) => {
      // Edits from the server go to the editor; edits from the editor go to the
      // server; a save made here (http) goes to both.
      if (origin !== "renderer") {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, messageSync);
        syncProtocol.writeUpdate(encoder, update);
        sendToEditor(encoding.toUint8Array(encoder));
      }
      if (origin !== "server") {
        unconfirmed = true;
        outbox.push(update);
        flushTimer ??= setTimeout(() => void flush(), sendBatchMs);
      }
    });

    /** Answers the editor once the server has stored all edits made so far. */
    const whenStored = (answer: () => void) => {
      if (!confirms || !canEdit || (!unconfirmed && !waiting.length)) {
        answer();
        return;
      }
      const id = ++lastConfirmation;
      waiting.push({ id, answer });
      unconfirmed = false;
      if (flushTimer) clearTimeout(flushTimer);
      void flush()
        .then(() => {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, messageStored);
          encoding.writeVarUint(encoder, id);
          server?.send(encoding.toUint8Array(encoder));
        })
        .catch(() => undefined);
    };

    const ping = () => {
      const quiet = Date.now() - lastReceived >= pingEveryMs / 2;
      if (!quiet || !server?.sendText) {
        pingTimer = setTimeout(ping, pingEveryMs);
        return;
      }
      const askedAt = Date.now();
      server.sendText("ping");
      pingTimer = setTimeout(() => {
        if (lastReceived >= askedAt) {
          pingTimer = setTimeout(ping, pingEveryMs);
          return;
        }
        const dead = server;
        shutdown(1006, "");
        dead?.close();
      }, pingTimeoutMs);
    };

    const session: LiveSession = {
      projectId,
      path: filePath,
      doc,
      applyLocal: (change) => change(doc),
    };

    const compact = async (seq: number) => {
      const snapshot = await encryptBytes(
        key,
        projectId,
        "text",
        Y.encodeStateAsUpdate(doc),
      );
      const headers: Record<string, string> = {
        "content-type": "application/json",
        "x-latexdo-session": params.get("session") ?? "",
        "x-latexdo-client": params.get("clientId") ?? "",
        ...(params.get("share")
          ? { "x-latexdo-share-token": params.get("share")! }
          : {}),
      };
      await this.transport
        .request(
          `/api/projects/${encodeURIComponent(projectId)}/files/log?path=${encodeURIComponent(filePath)}`,
          "POST",
          headers,
          JSON.stringify({ data: base64(snapshot), replaceUpTo: seq }),
          60_000,
        )
        .catch(() => undefined);
    };

    const fromServer = async (data: Uint8Array) => {
      let decoder: decoding.Decoder;
      let type: number;
      try {
        decoder = decoding.createDecoder(data);
        type = decoding.readVarUint(decoder);
      } catch {
        return;
      }
      if (type === messageLog) {
        const seq = decoding.readVarUint(decoder);
        const count = decoding.readVarUint(decoder);
        const sealedUpdates: Uint8Array[] = [];
        for (let index = 0; index < count; index += 1) {
          sealedUpdates.push(decoding.readVarUint8Array(decoder));
        }
        const role = decoding.hasContent(decoder)
          ? decoding.readVarString(decoder)
          : "editor";
        canEdit = role === "editor" || role === "admin";
        confirms = decoding.hasContent(decoder) && decoding.readVarUint(decoder) >= 1;
        if (confirms && !closed) pingTimer ??= setTimeout(ping, pingEveryMs);
        let unreadable = 0;
        for (const sealed of sealedUpdates) {
          try {
            Y.applyUpdate(
              doc,
              await decryptBytes(key, projectId, "text", sealed),
              "server",
            );
          } catch {
            // Ignore anything this key did not seal.
            unreadable += 1;
          }
        }
        // The connection may have ended meanwhile. Its document is over: kept as
        // open, it would answer for the file and swallow every later save.
        if (closed) return;
        // The editor connects now, seeing the whole document at once.
        ready = true;
        this.sessions.add(session);
        handlers.onOpen();
        for (const message of toEditor.splice(0)) handlers.onMessage(message);
        if (canEdit) {
          // Ask the editor for anything the server is missing (offline edits).
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, messageSync);
          syncProtocol.writeSyncStep1(encoder, doc);
          handlers.onMessage(encoding.toUint8Array(encoder));
          // A snapshot replaces the entries for everyone, so never one that
          // leaves out what this computer could not read.
          if (count > compactAfterEntries && !unreadable) void compact(seq);
        }
        return;
      }
      if (type === messageStored) {
        const id = decoding.readVarUint(decoder);
        while (waiting.length && waiting[0].id <= id) waiting.shift()!.answer();
        return;
      }
      if (type === messageUpdate) {
        decoding.readVarUint(decoder);
        try {
          const update = await decryptBytes(
            key,
            projectId,
            "text",
            decoding.readVarUint8Array(decoder),
          );
          Y.applyUpdate(doc, update, "server");
        } catch {
          // Ignore anything this key did not seal.
        }
        return;
      }
      if (type === messageCursor) {
        try {
          const plain = await decryptBytes(
            key,
            projectId,
            "cursor",
            decoding.readVarUint8Array(decoder),
          );
          if (plain[0] === messageAwareness) sendToEditor(plain);
        } catch {
          // Ignore anything this key did not seal.
        }
        return;
      }
      if (type === messageProjectPresence || type === messageJoinRequests) {
        try {
          const raw = JSON.parse(decoding.readVarString(decoder)) as unknown;
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, type);
          encoding.writeVarString(
            encoder,
            JSON.stringify(await this.openNames(raw, key)),
          );
          sendToEditor(encoding.toUint8Array(encoder));
        } catch {
          // A malformed presence or join-request frame is dropped.
        }
        return;
      }
      if (type === messageProjectChanged || type === messageDiscussion) {
        sendToEditor(data);
      }
    };

    const shutdown = (code: number, reason: string) => {
      if (closed) return;
      if (flushTimer) {
        clearTimeout(flushTimer);
        void flush();
      }
      closed = true;
      if (pingTimer) clearTimeout(pingTimer);
      this.sessions.delete(session);
      doc.destroy();
      handlers.onClose(code, reason);
    };

    server = await this.transport.openSocket(`${pathname}?${params}`, {
      onOpen: () => undefined,
      onMessage: (data) => {
        lastReceived = Date.now();
        void fromServer(data);
      },
      onText: () => {
        lastReceived = Date.now();
      },
      onClose: (code, reason) => shutdown(code, reason),
      onError: () => handlers.onError(),
    });

    return {
      send: (data) => {
        if (closed || !ready) return;
        let decoder: decoding.Decoder;
        let type: number;
        try {
          decoder = decoding.createDecoder(data);
          type = decoding.readVarUint(decoder);
        } catch {
          return;
        }
        if (type === messageSync) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, messageSync);
          try {
            if (!canEdit) {
              // Viewers only read: answer their questions, never take edits.
              const inner = syncProtocol.readSyncMessage(
                decoder,
                encoder,
                new Y.Doc(),
                "renderer",
              );
              if (inner === syncProtocol.messageYjsSyncStep1) {
                const reply = encoding.createEncoder();
                encoding.writeVarUint(reply, messageSync);
                syncProtocol.writeSyncStep2(reply, doc);
                handlers.onMessage(encoding.toUint8Array(reply));
              }
              return;
            }
            syncProtocol.readSyncMessage(decoder, encoder, doc, "renderer");
          } catch {
            return;
          }
          // The editor takes this answer as proof that its edits are saved.
          if (encoding.length(encoder) > 1)
            whenStored(() => {
              if (!closed) handlers.onMessage(encoding.toUint8Array(encoder));
            });
          return;
        }
        if (type === messageAwareness && server) {
          void encryptBytes(key, projectId, "cursor", data).then((sealed) => {
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, messageCursor);
            encoding.writeVarUint8Array(encoder, sealed);
            server?.send(encoding.toUint8Array(encoder));
          });
        }
      },
      close: (code, reason) => {
        // The last words typed may still be waiting: they go out first.
        if (flushTimer) clearTimeout(flushTimer);
        const sent = outbox.length || sealing ? flush().catch(() => undefined) : null;
        shutdown(code ?? 1000, reason ?? "");
        if (sent) void sent.then(() => server?.close(code, reason));
        else server?.close(code, reason);
      },
    };
  }
}
