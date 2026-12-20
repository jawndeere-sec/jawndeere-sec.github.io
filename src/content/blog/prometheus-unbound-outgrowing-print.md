---
title: "Prometheus Unbound: Outgrowing print() in a Local RAG Lab"
description: "Wiring OpenTelemetry, Tempo, Prometheus, Loki, and Grafana onto a local FastAPI + Ollama RAG lab—and what actually clicked along the way."
pubDate: 2026-12-19
slug: "prometheus-unbound-outgrowing-print"
heroImage: "/imagesforarticles/fire.jpg"
---

Coming into this module, I only knew *of* OpenTelemetry, Prometheus, and Grafana from the sidelines.

I understood OpenTelemetry as a standardized way to handle traces, logs, and events—roughly matching what "telemetry" means in a logging and security context. I knew Grafana was the dashboard layer, and that Prometheus usually rode alongside it, though I couldn't have told you what Prometheus actually did under the hood. Loki? Never heard of it.

That gap bothered me for a simple reason: my whole jam is understanding things end to end as much as possible. Telemetry is a massive part of my day job, and getting hands-on with how the plumbing actually works is the kind of depth that separates talking about a stack from genuinely owning it.

I want to be completely upfront before we get into the weeds: this entire observability stack was brand new to me. I learned it by having the concepts explained by Gemini, getting my head around how the pieces fit together, and then wiring in the configs and SDK calls it helped tailor for `portcullis-rag`. I'd like to write more of it solo next time, but we would have been here for six months if I tried to master OpenTelemetry, Prometheus, Loki, Tempo, and Grafana from scratch before shipping anything. Trading craftsmanship for efficiency where it makes sense was a deliberate call—and I own it.

## 1. Outgrowing `print()`

Up to this point in Portcullis (`FastAPI` + `Ollama` + `nomic-embed-text` + `qwen3:14b`), my debugging strategy lived in `print()` statements scattered inside `chat_with_ollama()`.

That worked when I was sitting in front of one local terminal watching one request at a time.

It stops working the moment you want a real, scalable way to trace activity, aggregate counts, and alert on problems across an ecosystem of services. You're not always going to have a terminal window open printing stdout on every piece of software—and even when you do, scrolling through raw text doesn't answer which stage slowed down or whether a silent `200 OK` skipped inference entirely.

Stepping into observability felt like graduating from "did my script run?" to "what is this system actually doing?"

## 2. First Contact with OpenTelemetry

The first thing I had to do was stop treating OpenTelemetry like one big black box and learn its moving parts in `app/telemetry.py`.

`Resource` clicked right away: before you measure anything, you have to label *which* service is emitting the telemetry (`"service.name": "portcullis-rag"`).

`Span` took longer to settle in. It felt foreign at first, until I framed it as OTel's basic unit of work—just one "thing you want to track." `Tracer` took another beat after that, because the name sounds almost redundant next to "trace," until you see the narrative: a single request flows through multiple steps, and the tracer ties all those spans together into one story sharing a `trace_id`.

The analogy that finally made the whole SDK feel familiar was a **message queue** (like RabbitMQ or SQS): a centralized depot where work gets collected, processed (`SimpleSpanProcessor` vs. `BatchSpanProcessor`), and handed off to whatever exporter is listening on the other side (`ConsoleSpanExporter` first, then OTLP later).

One piece that clicked immediately was swapping `SimpleSpanProcessor` for `BatchSpanProcessor`. Gathering spans asynchronously and shipping them in batches instead of blocking every request for a synchronous write felt just like avoiding a throughput chokepoint on firewall or proxy logs feeding a SIEM—the scalability upside was obvious right away.

I also ran into the same realization I had with testing: wrapping `search_index()` and the `qwen3:14b` call in spans forced me to think cleanly about *boundaries*. FastAPI even gave me the root `POST /ollama/chat` span for free once the global `TracerProvider` was registered.

Here is the core pattern inside `chat_with_ollama()` in `app/main.py`:

```python
with tracer.start_as_current_span("rag.retrieve") as span:
    result = search_index(request.prompt, policy_index)
    span.set_attribute("retrieval.matched", result.matched)
    span.set_attribute("retrieval.no_match", not result.matched)
    span.set_attribute("retrieval.top_score", result.top_score)
```

When I fired my first broadband query through Swagger and watched the terminal, the thing that surprised me most wasn't the timing—of course `gen_ai.chat` took way longer than `rag.retrieve`, since one is actually running a 14B model while the other is just doing vector math. It was how **verbose** the raw output was.

A single request dumped pages of JSON across stdout:

```json
{
    "name": "rag.retrieve",
    "context": {
        "trace_id": "0x591871a4c4019d28ff3a31996b25b161",
        "span_id": "0x18d4b8d4c230f6d4"
    },
    "attributes": {
        "retrieval.matched": true,
        "retrieval.no_match": false,
        "retrieval.top_score": 0.7692159238092764
    }
}
```

Between `rag.retrieve` (~29ms) and `gen_ai.chat` (~5.51s, 180 input tokens / 24 output tokens), every fact I wanted was *there*—it was just buried in terminal noise. That immediately set up why nobody actually reads raw OTel JSON for long.

## 3. Seeing It Move: Collector, Tempo, and Waterfalls

I've had passing familiarity with Docker and Kubernetes in the past through toy programs, just never with a real use case attached. Colliding with it head-on was a big reason I built Portcullis this way.

The biggest friction point in this layer wasn't Docker's architecture—it was YAML indentation. I've always tripped over whitespace-sensitive languages (one of the reasons I love C++ is that braces handle structure and indentation doesn't really matter). Inside `docker-compose.yml`, accidentally indenting `tempo:` and `grafana:` two spaces too far nested them *inside* `otel-collector:` instead of alongside it under `services:`:

```yaml
services:
  otel-collector:
    image: otel/opentelemetry-collector-contrib:latest
    ports:
      - "4318:4318"
    tempo:   # <-- 4 spaces: nested INSIDE otel-collector (broken)
      image: grafana/tempo:latest

  tempo:     # <-- 2 spaces: sibling under services (correct)
    image: grafana/tempo:latest
```

Once the containers were up, the networking mental model clicked right away. My Python app on the Mac dials `localhost:4318` (the Collector's front door), while Grafana inside Docker dials sibling containers by service name (`tempo:3200`). It felt a lot like splitting a single radio signal out into separate channels—one intake, distinct destinations.

Restarting `otel-collector` after editing `otel-collector-config.yaml` made sense too: `docker compose up -d` doesn't reload a mounted config file on a container that's already running, so you bounce it to pick up the new pipeline.

Once Tempo was wired into Grafana Explore, pages of verbose JSON turned into something I could read in two seconds:

* **Matched broadband query** (`trace_id` `ba40632f...6a166`): **`9.04s`**, **6 spans** — `rag.retrieve` took `25.48ms`, and `gen_ai.chat` took `9s`.
* **Off-topic sourdough query** (`trace_id` `61c3b506...d20de`): **`289.06ms`**, **5 spans** — `rag.retrieve` took `286.49ms`, and **`gen_ai.chat` didn't fire at all**.

![Grafana Tempo trace waterfall for the matched broadband query showing rag.retrieve at 25.48ms and gen_ai.chat at 9s](/imagesforarticles/otel-tempo-broadband-hit.png)

Both endpoints returned HTTP `200 OK`, and visually seeing `gen_ai.chat` disappear from the waterfall on the sourdough query was the moment the whole setup stopped feeling abstract. You didn't have to scroll through stdout or guess whether a guardrail saved an LLM call—the trace tree showed it directly.

*(If you want the exact `docker-compose.yml` and YAML configs without cluttering this post, they live in my [OTel + Grafana local stack setup](/cabinet/ai-security/otel-local-stack-setup/) drawer.)*

## 4. Zooming Out: Prometheus, Pull vs. Push, and Live Ratios

Tempo answers *"what happened on this specific request?"* Prometheus answers *"how often is this happening across the whole system?"*

To feed it, I added two counters in `app/telemetry.py` using OpenTelemetry's `MeterProvider` and `PeriodicExportingMetricReader`: `rag.requests` (incremented on every query) and `rag.no_match` (incremented only when retrieval fell below `min_score`). Prometheus automatically translates OTel's dots into underscores and appends `_total`—giving me `rag_requests_total` and `rag_no_match_total`.

The part that clicked conceptually was *why* Prometheus works on a **pull (scrape)** model instead of taking a synchronous firehose of events. Once you picture how fast event-by-event synchronous pushes choke a network, letting the Collector batch updates on a `/metrics` endpoint (`otel-collector:8889/metrics`) while Prometheus walks over every 5 seconds to grab a snapshot makes total sense.

Wiring Prometheus into Grafana also gave me my favorite small panic of the session. The first time I pasted `rag_no_match_total / rag_requests_total` into Grafana Explore, it threw a red syntax error:

```text
invalid TraceQL query: parse error at line 1, col 1: syntax error: unexpected IDENTIFIER
```

When your understanding of a stack is already light, a red error immediately makes you think you broke your config. Turned out the top dropdown in Explore was still set to **`tempo`** instead of **`prometheus`**—Grafana was trying to parse a Prometheus metric name as TraceQL.

That tiny snag locked in the mental model better than any diagram could: **Grafana is just the fancy HUD.** It doesn't store your telemetry or magically guess which language you're writing; you have to tell it which backend you're querying. (TraceQL and PromQL themselves are missions for another day—I barely scratched the surface on either.)

![Prometheus target health showing otel-collector:8889/metrics UP and scraped in 3ms](/imagesforarticles/otel-prometheus-targets-up.png)

Once I flipped the dropdown to `prometheus`, the graph drew a clean staircase stepping down from **`1.0` → `0.5` → `0.333`**. At first glance it was a *"huh, what am I looking at?"* moment—until it clicked that it was updating request by request as a simple fraction: `1 miss / 1 request`, then `1 / 2`, then `1 / 3`.

![Grafana Explore graph of rag_no_match_total divided by rag_requests_total stepping from 1.0 to 0.5 to 0.333](/imagesforarticles/otel-prometheus-ratio-graph.png)

*(Grafana also flagged a helpful yellow note right under the query box: dividing raw cumulative counters works for a quick demo, while production dashboards wrap them in `rate(...[5m])` so you see recent spikes instead of a lifetime average and don't break when a server restart resets counters to zero.)*

## 5. Correlated Logs, Honest Tradeoffs, and What Comes Next

The third and final pillar was **Loki**—logs linked straight to traces.

Putting it together took the exact same OpenTelemetry pattern (`LoggerProvider` → `BatchLogRecordProcessor` → `OTLPLogExporter` on `localhost:4318/v1/logs`), bridged to Python's standard `logging` module so any log written inside the `rag.retrieve` span automatically carried its `trace_id` and `span_id`.

Of course, the first time I queried `{service_name="portcullis-rag"}` in Grafana Explore, it came back completely blank: **`No logs found.`**

![Grafana Explore Loki query returning No logs found due to a stale time range](/imagesforarticles/otel-loki-no-logs-found.png)

I assumed I'd broken something until I checked two things: `curl` against Loki's labels API showed `service_name` was already indexed, and Loki's own container logs showed Grafana was querying a stale time window from **2.5 hours earlier** (`end_delta=2h34m32s`). Resetting the clock picker to **Last 15 minutes** brought the log right up:

![Grafana Explore Loki showing the correlated RAG retrieval hit log with span_id and trace_id](/imagesforarticles/otel-loki-correlated-log.png)

```text
2026-12-19 19:09:00.041  INFO  RAG retrieval hit source=personal_device_policy.md (top_score=0.806)
scope_name=portcullis-rag  span_id=d1cc3390fb2a0725  trace_id=0f1dc912c134db00d7a571e5ec0e1344
```

Seeing that single line was surprisingly satisfying. Between Tempo, Prometheus, and Loki, I finally had traces, metrics, and logs all flowing out of the same Python app—a small, admittedly rough, but genuinely **complete** toolkit for seeing what was happening even if I had zero terminal access.

Watching something I had worked hard to build show up in real observability tooling made every clunky step worth it, even if I needed an exceptional amount of help my first time through.

### What This Stack Still Doesn't Prove

To keep the evidence boundaries honest, this is still a local single-user lab:

* Grafana runs with anonymous Admin login enabled (strictly loopback-only).
* Tempo, Prometheus, and Loki store everything in ephemeral local containers.
* The OTel Collector still keeps `debug` exporters turned on alongside the real backends, and `batch` throws a deprecation warning in `otelcol-contrib` `0.167.0`.

What I want to see next is this same stack running against something generating way more traffic—ideally a live, messy workload—so I can watch real trends, learn TraceQL and PromQL properly, and see what observability looks like at actual operating altitude.

### The Real Takeaway

If you're tackling OpenTelemetry, Prometheus, Loki, and Grafana for the first time, my advice is simple: **collision-driven development kills research-as-procrastination every time.**

Don't know what a tracer is? Look it up when you hit it. Don't know why your YAML broke? Ask early and often. Even when Gemini handed me the exact syntax, I still typed it in myself—and once the repeated patterns became obvious, I started jumping ahead on my own.

If you want to learn a new corner of infrastructure, go forth and suck ass at it for a little while. Collide with the wall, feel the confusion, get the help, rinse, repeat until it lights up green.

*(For the full copy-pasteable configs and setup commands, see the [OpenTelemetry RAG observability](/cabinet/ai-security/otel-rag-observability/) and [OTel + Grafana local stack setup](/cabinet/ai-security/otel-local-stack-setup/) drawers in my Technical Cabinet.)*
