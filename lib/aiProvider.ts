import type { AiGenerationRequest, AiGenerationResponse } from '../src/types.ts';

export interface AiStudyProvider {
  readonly modelName: string;
  generateStudyContent(request: AiGenerationRequest): Promise<AiGenerationResponse>;
}
