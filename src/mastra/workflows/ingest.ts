import { MDocument } from "@mastra/rag";
import { PgVector } from "@mastra/pg";
import OpenAI from "openai";
import fs from "fs";
import path from "path";
import pdfParse from "pdf-parse";
import "dotenv/config";

const openaiClient = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!,
});

async function ingest() {
  const dir = path.resolve("data/letters");
  const files = fs.readdirSync(dir);

  console.log(" Starting ingestion process...");
  console.log("Database URL:", process.env.DATABASE_URL ? "Set" : "Missing");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY environment variable is required");
  }

  // Setup PgVector with your Postgres connection
  const vectorStore = new PgVector({
    connectionString: process.env.DATABASE_URL!,
  });

  // Create index for embeddings (dimension = 1536 for text-embedding-3-small)
  try {
    await vectorStore.createIndex({
      indexName: "letters_embeddings",
      dimension: 1536,
    });
    console.log(" Vector index created/verified");
  } catch (error) {
    console.log(" Vector index might already exist, continuing...");
  }

  for (const file of files) {
    console.log(` Processing ${file}...`);
    
    let text: string;
    
    try {
      if (file.toLowerCase().endsWith('.pdf')) {
        // Handle PDF files
        const pdfBuffer = fs.readFileSync(path.join(dir, file));
        const pdfData = await pdfParse(pdfBuffer);
        text = pdfData.text;
        console.log(` Extracted ${text.length} characters from PDF`);
      } else {
        // Handle text files
        text = fs.readFileSync(path.join(dir, file)).toString();
      }
    } catch (error) {
      console.error(` Error reading file ${file}:`, error);
      continue;
    }

    // Basic validation
    if (text.length < 100) {
      console.log(` File ${file} seems too short (${text.length} chars), skipping...`);
      continue;
    }

    // Clean up the text
    text = text
      .replace(/\r\n/g, '\n')  // Normalize line endings
      .replace(/\n{3,}/g, '\n\n')  // Remove excessive line breaks
      .trim();

    // Wrap content in Mastra Document with metadata
    const doc = MDocument.fromText(text, { 
      metadata: { 
        source: file,
        extractedAt: new Date().toISOString(),
        characterCount: text.length
      } 
    });

    // Split into chunks
    const chunks = await doc.chunk({
      strategy: "recursive",
      size: 512,
      overlap: 50,
      separators: ["\n\n", "\n", ". ", " "],
    });

    console.log(` Created ${chunks.length} chunks for ${file}`);

    // Generate embeddings for each chunk in batches to avoid rate limits
    const embeddings: number[][] = [];
    const metadata: any[] = [];
    const batchSize = 10; // Process 10 chunks at a time
    
    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      console.log(` Processing batch ${Math.floor(i/batchSize) + 1}/${Math.ceil(chunks.length/batchSize)} for ${file}`);
      
      const batchPromises = batch.map(async (chunk, batchIndex) => {
        const globalIndex = i + batchIndex;
        try {
          // Clean chunk text
          const cleanText = chunk.text.trim().replace(/\s+/g, ' ');
          
          if (cleanText.length < 10) {
            console.log(` Skipping very short chunk ${globalIndex}`);
            return null;
          }

          // Use OpenAI client directly
          const embeddingResponse = await openaiClient.embeddings.create({
            model: "text-embedding-3-small",
            input: cleanText,
          });

          const embedding = embeddingResponse.data[0].embedding;
          
          return {
            embedding,
            metadata: { 
              source: file,
              chunkIndex: globalIndex,
              text: cleanText,
              originalLength: chunk.text.length,
              cleanedLength: cleanText.length
            }
          };
        } catch (error) {
          console.error(`❌ Error creating embedding for chunk ${globalIndex} of ${file}:`, error);
          return null;
        }
      });

      const results = await Promise.all(batchPromises);
      
      for (const result of results) {
        if (result) {
          embeddings.push(result.embedding);
          metadata.push(result.metadata);
        }
      }

      // Small delay to respect rate limits
      if (i + batchSize < chunks.length) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    if (embeddings.length === 0) {
      console.log(`⚠️  No embeddings created for ${file}, skipping...`);
      continue;
    }

    // Upsert into pgvector
    try {
      await vectorStore.upsert({
        indexName: "letters_embeddings",
        vectors: embeddings,
        metadata: metadata,
      });
      console.log(`✅ Ingested ${file} (${embeddings.length}/${chunks.length} chunks successfully processed)`);
    } catch (error) {
      console.error(`❌ Error upserting ${file}:`, error);
      continue;
    }
  }

  console.log("🎉 All letters ingested successfully!");
}

// Add error handling for the main function
ingest()
  .then(() => {
    console.log("✅ Ingestion completed successfully!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("❌ Ingestion failed:", error);
    if (error.message.includes('DATABASE_URL')) {
      console.log("💡 Make sure your .env file has DATABASE_URL set");
    }
    if (error.message.includes('OPENAI_API_KEY')) {
      console.log("💡 Make sure your .env file has OPENAI_API_KEY set");
    }
    process.exit(1);
  });