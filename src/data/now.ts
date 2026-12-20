export type NowCard = {
  label: string;
  title: string;
  summary: string;
  bullets?: string[];
  note?: string;
};

export const NOW_CARDS: NowCard[] = [
  {
    label: "Current project",
    title: "Portcullis: breaking and instrumenting a local RAG pipeline.",
    summary:
      "I'm building a local AI security lab (FastAPI + Ollama with qwen3:14b and nomic-embed-text) to understand how real RAG systems behave—and fail—under the hood. Right now that means moving past print() statements into real observability, trust-boundary testing, and honest evidence boundaries.",
    bullets: [
      "Wired up a full local OpenTelemetry stack (Collector, Tempo, Prometheus, Loki, and Grafana) so I can trace requests, track miss ratios, and correlate logs with trace_id/span_id.",
      "Built metadata filtering to stop deprecated 2024 policy docs from leaking into answers, plus a baseline indirect prompt-injection test proving XML delimiters alone still let qwen3:14b leak.",
      "Next up: hybrid lexical + semantic search with Top-K re-ranking, and MCP tool-call gating.",
    ],
  },
  {
    label: "Current books",
    title: "Finally catching up on the sci-fi & cyberpunk classics",
    summary:
      "After finally getting around to watching the original Blade Runner, I've been on a mission to actually read the foundational sci-fi and cyberpunk books I somehow skipped for years.",
    bullets: [
      "A little ways into Neuromancer by William Gibson right now.",
      "Next up on the list: Dune and Dune Messiah.",
    ],
  },
  {
    label: "Current rotation",
    title: "The Sword, Warp Riders, and Bilmuri (always)",
    summary:
      "Big riffs and weird energy are running the headphones right now. It's been a lot of The Sword—especially Warp Riders—with Bilmuri firmly parked on rotation as always.",
    bullets: [
      "Warp Riders by The Sword has been getting a heavy amount of playtime.",
      "Bilmuri remains a permanent fixture on the queue.",
    ],
  },
  {
    label: "Learning thread",
    title: "AI/ML systems from the inside out (with math as I hit it)",
    summary:
      "I flipped my study order to learn how modern LLMs actually work end to end first—using a pen-and-paper notebook and closed-book teach-it-back checks—and pulling in the underlying math right when a real mechanism needs it. It pairs directly with the applied security work inside Portcullis and my Technical Cabinet notes.",
    bullets: [
      "Worked through tokenization, embeddings, residual streams, attention vs. MLP/SwiGLU, and KV caches using plain numbers before formal notation.",
      "Currently digging into prediction and decoding: unembedding matrices, logits, temperature scaling, Softmax, and Top-K/Top-P/Min-P sampling.",
      "Keeping collision-driven development front and center—build it, watch it break, document the boundary, and stay slow where real understanding matters.",
    ],
  },
  {
    label: "Non-techie stuff",
    title: "Guitar, Yousician, and falling victim to Path of Exile II",
    summary:
      "When I step away from terminals and notebooks, it's mostly trying to get cleaner on guitar—and losing hours to Path of Exile II.",
    bullets: [
      "Putting regular reps into guitar practice alongside Yousician.",
      "Officially fell victim to Path of Exile II and have zero regrets about it.",
    ],
  },
];
