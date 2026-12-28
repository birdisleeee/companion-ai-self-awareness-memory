"""Optional, loopback-only vector ranking. No credentials, redirects, proxies or persistent vector store."""
import http.client
import json
import math


class LocalRanker:
    def __init__(self, ctx):
        self.model = ctx.get_config("embedding_model", "")
        self.port = ctx.get_config("embedding_port", 11434)
        self.threshold = ctx.get_config("embedding_min_score", 0.65)
        if (not isinstance(self.model, str) or len(self.model) > 160 or self.model.strip() != self.model
                or type(self.port) is not int or not 1 <= self.port <= 65535
                or type(self.threshold) not in (int, float) or not 0 < self.threshold <= 1):
            raise ValueError("INVALID_EMBEDDING_CONFIGURATION")
        self.status = {"mode": "bm25", "semantic": "ready" if self.model else "disabled"}

    def _vectors(self, texts):
        payload = json.dumps({"model": self.model, "input": texts}, ensure_ascii=False).encode()
        client = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            client.request("POST", "/v1/embeddings", body=payload, headers={"Content-Type": "application/json"})
            response = client.getresponse()
            if response.status != 200:
                raise ValueError("EMBEDDING_ENDPOINT_FAILED")
            raw = response.read(8_000_001)
            if len(raw) > 8_000_000:
                raise ValueError("EMBEDDING_RESPONSE_TOO_LARGE")
        finally:
            client.close()
        rows = json.loads(raw)["data"]
        if not isinstance(rows, list) or len(rows) != len(texts):
            raise ValueError("EMBEDDING_COVERAGE_MISMATCH")
        vectors = {}
        for row in rows:
            index, vector = row["index"], row["embedding"]
            if (type(index) is not int or index in vectors or not 0 <= index < len(rows)
                    or not isinstance(vector, list) or not 1 <= len(vector) <= 8192
                    or not all(type(x) in (int, float) and math.isfinite(x) for x in vector)):
                raise ValueError("INVALID_EMBEDDING")
            norm = math.hypot(*vector)
            if not norm or not math.isfinite(norm):
                raise ValueError("INVALID_NORM")
            vectors[index] = [x / norm for x in vector]
        if any(len(v) != len(vectors[0]) for v in vectors.values()):
            raise ValueError("EMBEDDING_DIMENSION_MISMATCH")
        return vectors

    def rank(self, query, bridge, enabled):
        if not self.model or not query.strip():
            return None
        if not enabled:
            self.status = {"mode": "bm25", "semantic": "capture_disabled"}
            return None
        try:
            batch = bridge.call("embedding_input", timeout=15)
            docs = batch["documents"]
            if not docs:
                self.status = {"mode": "bm25", "semantic": "empty"}
                return None
            vecs = self._vectors([query[:2000]] + [item["text"] for item in docs])
            scores = [(sum(x * y for x, y in zip(vecs[0], vecs[i])), doc["id"]) for i, doc in enumerate(docs, 1)]
            ids = [identity for score, identity in sorted(scores, reverse=True) if score >= self.threshold]
            self.status = {"mode": "hybrid", "semantic": "ranked", "covered": len(docs), "total": batch["total"]}
            return {"ids": ids, "revision": batch["revision"]}
        except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, OverflowError, RecursionError):
            self.status = {"mode": "bm25", "semantic": "fallback"}
            return None
