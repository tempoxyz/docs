import { Embedding, Reranker, Retriever, VectorStore } from 'vocs/config'

export function docsRetriever(endpoint?: string, vectorFormat?: VectorStore.Format) {
  return Retriever.local({
    embedding: Embedding.cloudflare(),
    endpoint,
    hybrid: true,
    reranker: Reranker.cloudflare(),
    vectorStore: VectorStore.static({ format: vectorFormat }),
    sources: [
      { url: 'https://viem.sh/llms.txt', label: 'viem' },
      { url: 'https://wagmi.sh/llms.txt', label: 'wagmi' },
      { url: 'https://mpp.dev/llms.txt', label: 'mpp' },
      { url: 'https://accounts.tempo.com/llms.txt', label: 'accounts' },
    ],
  })
}
