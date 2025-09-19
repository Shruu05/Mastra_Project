import { createTool } from "@mastra/core";
import { PgVector } from "@mastra/pg";
import { z } from "zod";
import OpenAI from "openai";


const openaiClient = new OpenAI({
  apiKey: 'OpenAI_API_Key',
});

export const vectorSearch = createTool({
  id: "vectorSearch",
  description: "Search Berkshire Hathaway shareholder letters by semantic similarity to find relevant information",
  inputSchema: z.object({
    query: z.string().describe("The search query to find relevant content in the shareholder letters"),
  }),
  execute: async ({ context: { query } }) => {
    try {
      const vectorStore = new PgVector({
        connectionString: process.env.DATABASE_URL!,
      });

      // Generate embedding for the query using OpenAI client directly
      const embeddingResponse = await openaiClient.embeddings.create({
        model: "text-embedding-3-small",
        input: query,
      });

      const embedding = embeddingResponse.data[0].embedding;

      // Search for similar vectors
      const results = await vectorStore.query({
        indexName: "letters_embeddings",
        queryVector: embedding,
        topK: 5,
      });

      return {
        results: results.map((r: any) => ({
          text: r.text,
          source: r.metadata?.source || "unknown",
          score: r.score || 0,
        }))
      };
    } catch (error) {
      console.error("Vector search error:", error);
      return { 
        results: [], 
        error: "Failed to search the letters database" 
      };
    }
  },
});