export interface SocialCrawlEnvelope {
  success: boolean;
  data?: unknown;
  credits_used?: number;
  credits_remaining?: number;
  cached?: boolean;
  pagination?: unknown;
  error?: unknown;
  message?: unknown;
  code?: unknown;
}

export interface SocialCrawlPagination {
  nextCursor?: string;
  hasMore: boolean;
  pageSize: number;
}
