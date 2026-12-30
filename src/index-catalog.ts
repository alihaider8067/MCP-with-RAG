import "./env.js";
import { embedTexts, toVectorLiteral } from "./embeddings.js";
import { pool, query } from "./tools.js";

type Product = {
  product_id: number;
  product_name: string;
  quantity_per_unit: string | null;
  category_name: string | null;
  category_description: string | null;
};

try {
  const products = await query(
    `SELECT p.product_id, p.product_name, p.quantity_per_unit,
            c.category_name, c.description AS category_description
     FROM products p
     LEFT JOIN categories c ON c.category_id = p.category_id
     ORDER BY p.product_id`,
  ) as Product[];

  const content = products.map(product => [
    `Product: ${product.product_name}`,
    product.category_name ? `Category: ${product.category_name}` : "",
    product.category_description ? `Category details: ${product.category_description}` : "",
    product.quantity_per_unit ? `Packaging: ${product.quantity_per_unit}` : "",
  ].filter(Boolean).join("\n"));

  const vectors: number[][] = [];
  for (let start = 0; start < content.length; start += 64) {
    vectors.push(...await embedTexts(content.slice(start, start + 64)));
  }

  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    for (let i = 0; i < products.length; i++) {
      await db.query(
        `INSERT INTO northwind_embeddings
           (source_table, source_id, chunk_index, content, embedding, metadata)
         VALUES ('products', $1, 0, $2, $3::vector, $4::jsonb)
         ON CONFLICT (source_table, source_id, chunk_index)
         DO UPDATE SET content=EXCLUDED.content, embedding=EXCLUDED.embedding,
                       metadata=EXCLUDED.metadata, updated_at=NOW()`,
        [
          String(products[i].product_id),
          content[i],
          toVectorLiteral(vectors[i]),
          JSON.stringify({ product_name: products[i].product_name }),
        ],
      );
    }
    const ids = products.map(product => String(product.product_id));
    await db.query(
      "DELETE FROM northwind_embeddings WHERE source_table='products' AND NOT (source_id = ANY($1::text[]))",
      [ids],
    );
    await db.query("COMMIT");
    console.log(`Indexed ${products.length} product catalog records.`);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
} finally {
  await pool.end();
}
