import { NextResponse } from "next/server";
import { z } from "zod";
import { createNode, getAllNodes } from "@/db/repository";
import { NODE_CATEGORIES, type NodeCategory } from "@/lib/types";

const CreateNodeSchema = z.object({
  node_id: z.string().optional(),
  category: z.enum(NODE_CATEGORIES),
  lemma: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().optional(),
  static_weight: z.number().min(0).max(100).optional(),
  dynamic_weight: z.number().min(1).max(100).optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const categoryParam = searchParams.get("category");

  if (categoryParam && NODE_CATEGORIES.includes(categoryParam as NodeCategory)) {
    const items = getAllNodes(categoryParam as NodeCategory);
    return NextResponse.json({ nodes: items });
  }

  const items = getAllNodes();
  return NextResponse.json({ nodes: items });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CreateNodeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid node payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const created = createNode(parsed.data);
    return NextResponse.json({ node: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create node.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
