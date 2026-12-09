import type { NodeDto, NodeKind } from "@/core/interfaces/node";

export interface NodeKindDescriptor {
  kind: NodeKind;
  label: string;
  isContainer?: boolean;
  supportsYjs?: boolean;
  defaultTitle: string;
  defaultStatus?: string;
  defaultMetadata?: () => Record<string, unknown>;
  defaultContent?: () => string | null;
  getYjsRoomName?: (node: NodeDto) => string | null;
}

const registry = new Map<string, NodeKindDescriptor>();

export function registerNodeKind(descriptor: NodeKindDescriptor): void {
  registry.set(descriptor.kind, descriptor);
}

export function getNodeKindDescriptor(kind: NodeKind): NodeKindDescriptor {
  return (
    registry.get(kind) ?? {
      kind,
      label: kind.charAt(0).toUpperCase() + kind.slice(1),
      isContainer: false,
      supportsYjs: false,
      defaultTitle: "Untitled",
      defaultStatus: "DRAFT",
    }
  );
}

export function listRegisteredNodeKinds(): NodeKindDescriptor[] {
  return Array.from(registry.values());
}

// Built-in core kinds (extensible by calling registerNodeKind from any feature module)
registerNodeKind({
  kind: "folder",
  label: "Folder",
  isContainer: true,
  supportsYjs: false,
  defaultTitle: "Untitled Folder",
  defaultStatus: "PUBLISHED",
  defaultContent: () => null,
  getYjsRoomName: () => null,
});

registerNodeKind({
  kind: "doc",
  label: "Document",
  isContainer: false,
  supportsYjs: true,
  defaultTitle: "Untitled",
  defaultStatus: "DRAFT",
  defaultContent: () => "",
  getYjsRoomName: (node) => {
    const m = node.slug?.match(/^doc-(\d+)$/);
    return m ? `doc-${m[1]}` : `doc-${node.id}`;
  },
});

registerNodeKind({
  kind: "canvas",
  label: "Canvas",
  isContainer: false,
  supportsYjs: true,
  defaultTitle: "Untitled Canvas",
  defaultStatus: "PUBLISHED",
  defaultContent: () => JSON.stringify({ elements: [], appState: {}, files: {} }),
  getYjsRoomName: (node) => {
    const m = node.slug?.match(/^canvas-(\d+)$/);
    return m ? `canvas-${m[1]}` : `canvas-${node.id}`;
  },
});

registerNodeKind({
  kind: "note",
  label: "Note",
  isContainer: false,
  supportsYjs: false,
  defaultTitle: "Untitled Note",
  defaultStatus: "DRAFT",
  defaultContent: () => "",
  getYjsRoomName: () => null,
});
