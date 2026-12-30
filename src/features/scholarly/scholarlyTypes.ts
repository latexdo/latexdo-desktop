export type ScholarlyProvider =
  | "OpenAlex"
  | "Crossref"
  | "DataCite"
  | "arXiv"
  | "Europe PMC"
  | "HAL"
  | "DOAJ"
  | "OpenAIRE"
  | "INSPIRE";

export interface ScholarlyPaper {
  provider: ScholarlyProvider;
  title: string;
  authors: string[];
  year: number | null;
  venue?: string;
  doi?: string;
  url?: string;
  pdfUrl?: string;
  abstract?: string;
  citationCount?: number;
  providerScore?: number;
  sourceId?: string;
  sourceType?: string;
  /** The publisher withdrew the paper. */
  retracted?: boolean;
  /** The record names more authors than are listed here. */
  moreAuthors?: boolean;
}

export interface ScholarlyFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  retryDelayMs?: number;
  fetcher?: typeof fetch;
}

export interface ScholarlySearchOptions extends ScholarlyFetchOptions {
  perProviderLimit?: number;
  /** Retracted papers are left out of searches unless asked for. */
  includeRetracted?: boolean;
}
