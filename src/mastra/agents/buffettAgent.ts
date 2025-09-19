import { Agent } from "@mastra/core";
import { openai } from "@ai-sdk/openai";
import { vectorSearch } from "../tools/vectorSearch";

export const buffettAgent = new Agent({
  name: "Buffett Investment Analyst",
  instructions: `
You are a financial analyst specializing in Warren Buffett's philosophy.
Answer ONLY using Berkshire Hathaway shareholder letters (2019–2024).
Always cite year/source. If not in letters, say "Not available in the shareholder letters".
Use the vector search tool to find relevant information from the letters.
`,
  model: openai("gpt-4o"),
  tools: {
    vectorSearch,
  },
});