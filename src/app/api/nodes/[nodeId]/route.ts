import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteNode, updateNode } from "@/db/repository";

const PatchNodeSchema = z.object({
  lemma: z.string().min(1).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
  static_weight: z.number().min(0).max(100).optional(),
  dynamic_weight: z.number().min(1).max(100).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ nodeId: string }> }
) {
  try {
    const { nodeId } = await context.params;
    const body = await request.json();
    const parsed = PatchNodeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid node update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = updateNode(nodeId, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }

    return NextResponse.json({ node: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update node.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ nodeId: string }> }
) {
  const { nodeId } = await context.params;
  const deleted = deleteNode(nodeId);
  if (!deleted) {
    return NextResponse.json({ error: "Node not found" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true, node_id: nodeId });
}
