export type KnownNodeKind = "folder" | "doc" | "canvas" | "note";

/** Extensible node kind — supports future types ("sheet", "kanban", "code", "asset", ...) */
export type NodeKind = KnownNodeKind | (string & {});

export interface NodeDto {
  id: string;
  ownerId?: string;
  parentId: string | null;
  kind: NodeKind;
  title: string;
  slug: string;
  status: string;
  sortOrder: number;
  metadata: string | null;
  content: string | null;
  contentHash?: string | null;
  version?: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNodeRequest {
  id?: string;
  parentId?: string | null;
  kind: NodeKind;
  title?: string;
  slug?: string;
  status?: string;
  sortOrder?: number;
  metadata?: string | null;
  content?: string | null;
}

export interface UpdateNodeRequest {
  parentId?: string | null;
  title?: string;
  slug?: string;
  status?: string;
  sortOrder?: number;
  metadata?: string | null;
  content?: string | null;
  deletedAt?: string | null;
}

export interface NodeSyncResponse {
  items: NodeDto[];
  server_time: string;
}

export function parseNodeMetadata<T extends Record<string, unknown> = Record<string, unknown>>(
  raw: string | null | undefined
): T {
  if (!raw) return {} as T;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

export function serializeNodeMetadata(meta: Record<string, unknown>): string {
  return JSON.stringify(meta);
}
