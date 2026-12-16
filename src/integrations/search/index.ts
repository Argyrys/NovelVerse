export { getSearchClient, resetSearchClient } from "./client";
export { novelIndexUid, NOVEL_INDEX_SETTINGS, toSearchDocument, hitToNovelCard } from "./novel-index";
export type { NovelSearchDocument } from "./novel-index";
export { buildFilter, buildSort, buildSearchRequest, SEARCH_FACETS } from "./filters";
export type { SearchRequest } from "./filters";
export { searchNovels, catalogQuery } from "./search";
export type { CatalogResult, SearchEngine, SearchDeps, IndexSearchResult } from "./search";
export { reindexAll, syncNovel, removeNovelFromIndex } from "./sync";
export type { ReindexSummary } from "./sync";
