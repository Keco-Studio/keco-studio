const imageErrors = {
  IMAGE_SERVICE_UNAVAILABLE: {
    status: 503,
    message: 'Image generation service is unavailable. Ask an administrator to start or deploy the pixellab-character function, then retry.',
  },
  IMAGE_PROVIDER_NOT_CONFIGURED: {
    status: 503,
    message: 'Image generation is not configured. Ask an administrator to check the PixelLab API token.',
  },
  IMAGE_PROVIDER_QUOTA_EXCEEDED: {
    status: 402,
    message: 'PixelLab image credits are exhausted. Add credits to the configured PixelLab account before retrying.',
  },
  IMAGE_PROVIDER_RATE_LIMITED: {
    status: 429,
    message: 'PixelLab is receiving too many requests. Wait a moment before retrying.',
  },
  IMAGE_GENERATION_FORBIDDEN: {
    status: 403,
    message: 'Image generation is not authorized for this project.',
  },
  IMAGE_GENERATION_FAILED: {
    status: 502,
    message: 'Image generation did not complete. Please retry.',
  },
} as const;

export type StoryboardImageErrorCode = keyof typeof imageErrors;

export class StoryboardImageGenerationError extends Error {
  readonly status: number;
  readonly publicMessage: string;

  constructor(readonly code: StoryboardImageErrorCode) {
    super(imageErrors[code].message);
    this.name = 'StoryboardImageGenerationError';
    this.status = imageErrors[code].status;
    this.publicMessage = imageErrors[code].message;
  }
}
