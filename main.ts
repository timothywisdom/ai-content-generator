import { GoogleGenerativeAI } from "@google/generative-ai";
import * as dotenv from "dotenv";

// Load environment variables
dotenv.config();

// USER INPUTS - update goals and guidelines to your liking
const goal = "Tweet about the latest news and trends in the crypto space.";

const guidelines = [
  "Must use thee latest news and trends in the crypto space.",
  "Must be less that 140 characters.",
  "Must be in the English language.",
  "Must be engaging and interesting.",
  "Must be relevant to the crypto space.",
  "Must be written in a conversational tone.",
  "Must be written in a engaging and interesting tone.",
];

// Configuration constants
const MAX_ATTEMPTS = 3;
const SCORE_THRESHOLD = 100; // Minimum score percentage to accept content

/**
 * A class that orchestrates the creation of LLM prompts from goals and guidelines.
 * Takes structured input and formats it into a comprehensive prompt for language models.
 */
class PromptOrchestrator {
  private goal: string;
  private guidelines: string[];

  /**
   * Creates a new PromptOrchestrator instance.
   *
   * <param name="goal">The main objective or goal for the content generation</param>
   * <param name="guidelines">Array of guidelines that must be followed</param>
   */
  constructor(goal: string, guidelines: string[]) {
    this.goal = goal;
    this.guidelines = guidelines;
  }

  /**
   * Generates a formatted LLM prompt from the goal and guidelines.
   * Optionally includes emphasis on previously failed guidelines.
   *
   * <param name="failedGuidelines">Optional array of guidelines that failed in previous attempts</param>
   * <returns>A formatted string ready to be sent to an LLM</returns>
   */
  generatePrompt(failedGuidelines: string[] = []): string {
    const guidelinesText = this.guidelines
      .map((guideline, index) => `${index + 1}. ${guideline}`)
      .join("\n");

    const failedGuidelinesText =
      failedGuidelines.length > 0
        ? failedGuidelines
            .map((guideline) => `⚠️ CRITICAL: ${guideline}`)
            .join("\n")
        : "";

    return `You are a content generator. Your task is to create content based on the following specifications:

GOAL:
${this.goal}

GUIDELINES:
${guidelinesText}

${
  failedGuidelines.length > 0
    ? `
PREVIOUSLY FAILED GUIDELINES (MUST ADDRESS THESE):
${failedGuidelinesText}

IMPORTANT: Pay special attention to the guidelines marked as CRITICAL above. These were not met in previous attempts and must be addressed in this generation.
`
    : ""
}

Please generate content that follows the goal and adheres to ALL the guidelines listed above${
      failedGuidelines.length > 0
        ? ", with special focus on any previously failed guidelines"
        : ""
    }.`;
  }

  /**
   * Updates the goal for this orchestrator.
   *
   * <param name="newGoal">The new goal to set</param>
   */
  setGoal(newGoal: string): void {
    this.goal = newGoal;
  }

  /**
   * Updates the guidelines for this orchestrator.
   *
   * <param name="newGuidelines">The new guidelines array to set</param>
   */
  setGuidelines(newGuidelines: string[]): void {
    this.guidelines = newGuidelines;
  }

  /**
   * Adds a new guideline to the existing guidelines.
   *
   * <param name="guideline">The guideline to add</param>
   */
  addGuideline(guideline: string): void {
    this.guidelines.push(guideline);
  }

  /**
   * Gets the current goal.
   *
   * <returns>The current goal string</returns>
   */
  getGoal(): string {
    return this.goal;
  }

  /**
   * Gets the current guidelines.
   *
   * <returns>The current guidelines array</returns>
   */
  getGuidelines(): string[] {
    return [...this.guidelines]; // Return a copy to prevent external modification
  }
}

/**
 * A service class for interacting with Google's Gemini AI API.
 * Handles content generation using the Gemini model.
 */
class GeminiService {
  private genAI: GoogleGenerativeAI;
  private model: any;
  private modelName: string;

  /**
   * Creates a new GeminiService instance.
   *
   * <param name="apiKey">The Google AI API key (optional, can use GEMINI_API_KEY env var)</param>
   */
  constructor(apiKey?: string, model: string = "gemini-2.5-flash") {
    const key = apiKey || process.env["GEMINI_API_KEY"];
    if (!key) {
      throw new Error(
        "Gemini API key is required. Set GEMINI_API_KEY environment variable or pass it to constructor."
      );
    }

    console.log("Initializing Gemini with model:", model);
    console.log("API key present:", key ? "Yes" : "No");

    this.genAI = new GoogleGenerativeAI(key);
    this.modelName = model;
    this.model = this.genAI.getGenerativeModel({ model: this.modelName });

    console.log("Gemini service initialized successfully");
  }

  /**
   * Generates content using Gemini AI based on the provided prompt.
   * Supports optional configuration parameters for temperature.
   *
   * <param name="prompt">The prompt to send to Gemini</param>
   * <param name="temperature">Controls randomness (0.0 to 1.0, default 0.7)</param>
   * <returns>A Promise that resolves to the generated content</returns>
   */
  async generateContent(
    prompt: string,
    temperature: number = 0.7
  ): Promise<string> {
    try {
      console.log("Sending prompt to Gemini...");

      // Create generation config if temperature is not default
      const generationConfig =
        temperature !== 0.7
          ? {
              temperature,
            }
          : undefined;

      // Use configured model or default model
      const model = generationConfig
        ? this.genAI.getGenerativeModel({
            model: this.modelName,
            generationConfig,
          })
        : this.model;

      const result = await model.generateContent(prompt);
      const response = await result.response;

      // Check if response has candidates and if they have content
      if (!response.candidates || response.candidates.length === 0) {
        throw new Error("No candidates returned from Gemini");
      }

      const candidate = response.candidates[0];
      console.log("Candidate finish reason:", candidate.finishReason);

      // Check if the response was truncated due to max tokens
      if (candidate.finishReason === "MAX_TOKENS") {
        console.warn(
          "Response was truncated due to max tokens limit (this shouldn't happen with unlimited tokens)"
        );
      }

      // Check if candidate has content
      if (
        !candidate.content ||
        !candidate.content.parts ||
        candidate.content.parts.length === 0
      ) {
        throw new Error("No content parts in candidate response");
      }

      const text = response.text();
      console.log("Raw Gemini response:", text);
      console.log("Response length:", text.length);

      if (!text || text.trim().length === 0) {
        throw new Error("Empty response from Gemini");
      }

      return text;
    } catch (error) {
      console.error("Error generating content with Gemini:", error);
      throw new Error(
        `Failed to generate content: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
    }
  }
}

/**
 * A class that evaluates generated content against goals and guidelines using Gemini AI.
 * Returns a score percentage based on how well the content meets the requirements.
 */
class Evaluator {
  private geminiService: GeminiService;

  /**
   * Creates a new Evaluator instance.
   *
   * <param name="geminiService">The GeminiService instance to use for evaluation</param>
   */
  constructor(geminiService: GeminiService) {
    this.geminiService = geminiService;
  }

  /**
   * Evaluates generated content against the goal and guidelines.
   *
   * <param name="content">The generated content to evaluate</param>
   * <param name="goal">The goal the content should achieve</param>
   * <param name="guidelines">Array of guidelines the content should follow</param>
   * <returns>A Promise that resolves to an evaluation result with score, feedback, and guideline results</returns>
   */
  async evaluateContent(
    content: string,
    goal: string,
    guidelines: string[]
  ): Promise<{
    score: number;
    feedback: string;
    passed: boolean;
    guidelineResults: { [guideline: string]: boolean };
    failedGuidelines: string[];
  }> {
    const evaluationPrompt = this.createEvaluationPrompt(
      content,
      goal,
      guidelines
    );

    try {
      const response = await this.geminiService.generateContent(
        evaluationPrompt
      );
      return this.parseEvaluationResponse(response);
    } catch (error) {
      console.error("Error evaluating content:", error);
      throw new Error(
        `Failed to evaluate content: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
    }
  }

  /**
   * Creates an evaluation prompt for Gemini to assess the content.
   *
   * <param name="content">The content to evaluate</param>
   * <param name="goal">The goal to check against</param>
   * <param name="guidelines">The guidelines to check against</param>
   * <returns>A formatted evaluation prompt</returns>
   */
  private createEvaluationPrompt(
    content: string,
    goal: string,
    guidelines: string[]
  ): string {
    const guidelinesText = guidelines
      .map((guideline, index) => `${index + 1}. ${guideline}`)
      .join("\n");

    return `You are an expert content evaluator. Your task is to evaluate the following content against the specified goal and guidelines.

GOAL:
${goal}

GUIDELINES:
${guidelinesText}

CONTENT TO EVALUATE:
"${content}"

Please evaluate this content and provide:
1. Specific feedback on which guidelines were met or missed
2. For each guideline, indicate whether it was met (true) or not met (false)
3. A list of failed guidelines for improvement

Respond in this exact JSON format:
{
  "feedback": "[detailed feedback about what was good and what needs improvement]",
  "guidelineResults": {
    "[guideline 1]": [true/false],
    "[guideline 2]": [true/false],
    "[guideline 3]": [true/false]
  },
  "failedGuidelines": ["[list of guidelines that were not met]"]
}`;
  }

  /**
   * Parses the evaluation response from Gemini into a structured result.
   * Calculates the score manually based on the percentage of guidelines that passed.
   *
   * <param name="response">The raw response from Gemini</param>
   * <returns>A parsed evaluation result</returns>
   */
  private parseEvaluationResponse(response: string): {
    score: number;
    feedback: string;
    passed: boolean;
    guidelineResults: { [guideline: string]: boolean };
    failedGuidelines: string[];
  } {
    try {
      // Extract JSON from the response (in case there's extra text)
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No JSON found in evaluation response");
      }

      const parsed = JSON.parse(jsonMatch[0]);

      const guidelineResults = parsed.guidelineResults || {};
      const failedGuidelines = parsed.failedGuidelines || [];

      // Calculate score manually based on guideline results
      const totalGuidelines = Object.keys(guidelineResults).length;
      const passedGuidelines = Object.values(guidelineResults).filter(
        (result) => result === true
      ).length;
      const score =
        totalGuidelines > 0
          ? Math.round((passedGuidelines / totalGuidelines) * 100)
          : 0;

      console.log(
        `Evaluation Results: ${passedGuidelines}/${totalGuidelines} guidelines passed (${score}%)`
      );

      return {
        score,
        feedback: parsed.feedback || "No feedback provided",
        passed: score >= SCORE_THRESHOLD,
        guidelineResults,
        failedGuidelines,
      };
    } catch (error) {
      console.error("Error parsing evaluation response:", error);
      console.error("Raw response:", response);

      // Fallback: return 0 score with error feedback
      return {
        score: 0,
        feedback:
          "Error parsing evaluation response. Raw response: " + response,
        passed: false,
        guidelineResults: {},
        failedGuidelines: [],
      };
    }
  }
}

/**
 * Main function that demonstrates the complete workflow:
 * 1. Creates a prompt using PromptOrchestrator
 * 2. Generates content using Gemini AI
 * 3. Evaluates the content against goals and guidelines
 * 4. Retries generation if evaluation fails (up to MAX_ATTEMPTS)
 * 5. Displays the final accepted content
 */
async function main() {
  try {
    // Create the prompt orchestrator
    const orchestrator = new PromptOrchestrator(goal, guidelines);

    console.log("Prompt Orchestrator initialized");
    console.log("================================");
    console.log("Goal:", goal);
    console.log("Guidelines:", guidelines.length, "items");
    console.log("\n" + "=".repeat(50) + "\n");

    // Initialize services
    const geminiService = new GeminiService();
    const evaluator = new Evaluator(geminiService);

    let bestContent = "";
    let bestScore = 0;
    let bestFeedback = "";
    let allFailedGuidelines: string[] = [];

    console.log(
      `Starting content generation with evaluation (max ${MAX_ATTEMPTS} attempts)...`
    );
    console.log(`Score threshold: ${SCORE_THRESHOLD}%`);

    // Retry loop with evaluation
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      console.log(`\n--- Attempt ${attempt}/${MAX_ATTEMPTS} ---`);

      try {
        // Generate prompt with failed guidelines from previous attempts
        const currentPrompt = orchestrator.generatePrompt(allFailedGuidelines);

        if (attempt > 1) {
          console.log(
            "Using enhanced prompt with focus on previously failed guidelines..."
          );
        }

        // Generate content
        console.log("Generating content...");
        const generatedContent = await geminiService.generateContent(
          currentPrompt,
          0.7 + (attempt - 1) * 0.1 // Increase creativity with each attempt
        );

        console.log("Generated Content:");
        console.log(`"${generatedContent}"`);

        // Evaluate content
        console.log("\nEvaluating content...");
        const evaluation = await evaluator.evaluateContent(
          generatedContent,
          goal,
          guidelines
        );

        console.log(`\nEvaluation Results:`);
        console.log(`Score: ${evaluation.score}%`);
        console.log(`Passed: ${evaluation.passed ? "✅ YES" : "❌ NO"}`);
        console.log(`Feedback: ${evaluation.feedback}`);

        // Display guideline results
        console.log(`\nGuideline Results:`);
        Object.entries(evaluation.guidelineResults).forEach(
          ([guideline, passed]) => {
            console.log(`  ${passed ? "✅" : "❌"} ${guideline}`);
          }
        );

        if (evaluation.failedGuidelines.length > 0) {
          console.log(`\nFailed Guidelines:`);
          evaluation.failedGuidelines.forEach((guideline) => {
            console.log(`  ❌ ${guideline}`);
          });
        }

        // Track all failed guidelines for next iteration
        allFailedGuidelines = [
          ...new Set([...allFailedGuidelines, ...evaluation.failedGuidelines]),
        ];

        // Keep track of best result
        if (evaluation.score > bestScore) {
          bestContent = generatedContent;
          bestScore = evaluation.score;
          bestFeedback = evaluation.feedback;
        }

        // Check if we meet the threshold
        if (evaluation.passed) {
          console.log(
            `\n🎉 SUCCESS! Content meets quality threshold (${evaluation.score}% >= ${SCORE_THRESHOLD}%)`
          );
          console.log("\nFinal Accepted Content:");
          console.log("======================");
          console.log(`"${generatedContent}"`);
          return; // Exit successfully
        }

        // If not the last attempt, show retry message
        if (attempt < MAX_ATTEMPTS) {
          console.log(
            `\n⚠️  Content below threshold (${evaluation.score}% < ${SCORE_THRESHOLD}%). Retrying...`
          );
        }
      } catch (error) {
        console.error(`Error in attempt ${attempt}:`, error);
        if (attempt === MAX_ATTEMPTS) {
          throw error; // Re-throw on final attempt
        }
      }
    }

    // If we get here, all attempts failed to meet threshold
    console.log(`\n⚠️  All ${MAX_ATTEMPTS} attempts completed. Best result:`);
    console.log(`Score: ${bestScore}% (threshold: ${SCORE_THRESHOLD}%)`);
    console.log(`Content: "${bestContent}"`);
    console.log(`Feedback: ${bestFeedback}`);
  } catch (error) {
    console.error("Error in main function:", error);
    process.exit(1);
  }
}

// Run the main function
main();
