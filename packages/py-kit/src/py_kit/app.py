"""FastAPI app factory — every Loft service boots through :func:`create_app`.

Wires (in one place, DRY): structured logging, request-id middleware, response
compression, the standard error envelope, Prometheus metrics, and the infra
probes ``/healthz`` (liveness) and ``/readyz`` (readiness). Probes and
``/metrics`` are infrastructure, deliberately *not* under ``/api/v1`` and
excluded from the OpenAPI schema.
"""

import uuid
from collections.abc import Awaitable, Callable, Sequence

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Lifespan, Message, Receive, Scope, Send

from py_kit.admission import AdmissionGate
from py_kit.body_limit import BodyLimitMiddleware, BodyLimitPolicy
from py_kit.config import BaseServiceSettings
from py_kit.errors import install_error_handlers
from py_kit.logging import (
    bind_request_context,
    clear_request_context,
    configure_logging,
    get_logger,
)
from py_kit.metrics import install_metrics

ReadinessCheck = Callable[[], Awaitable[str | None]]
"""Async callable that returns on success and raises on failure. Its
``__name__`` is used as the check's key in the ``/readyz`` report. Return
``None`` for a plain ``"ok"``, or a short status string (e.g. ``"skipped"``
when the dependency isn't configured yet) to report a non-default healthy
state."""

ReadinessWarning = Callable[[], str | None]
"""What an operator should know about a service that is ready all the same, or
``None``. It is read on every ``/readyz`` and shown under ``warnings`` there,
which is absent when there is none. The probe is not authenticated: no secrets."""

REQUEST_ID_HEADER = "X-Request-ID"

#: gzip level for response compression. Explicit, because Starlette's default
#: (9) is strictly WORSE than 6 on our real payloads — measured on the two
#: docs/PERF.md big parts, level 9 produced *more* bytes than level 6 (221 553
#: vs 220 873 on the tray; 92 180 vs 91 837 on the heat sink — level 9's larger
#: match window is a pessimisation on interleaved float streams) while costing
#: 4-9x the CPU (73 ms vs 17 ms; 90 ms vs 10 ms). Level 6 keeps the full 5.2x /
#: 11.9x ratio for ~10-17 ms on a ~1.1 MiB mesh. See docs/PERF.md PERF-4.
COMPRESSION_LEVEL = 6

#: Smallest response body worth compressing, in bytes. Set to one Ethernet MTU
#: rather than Starlette's 500: below ~1 500 B the body still rides in a single
#: TCP segment, so compression cannot save a round trip and only costs CPU on
#: both ends plus a ``Vary: Accept-Encoding`` that fragments caches. The
#: numbers this route actually sees (docs/PERF.md PERF-4): a small box mesh is
#: ~3 KiB and DOES compress; an error envelope or a probe body is ~100 B and
#: does not.
COMPRESSION_MINIMUM_SIZE = 1500

_logger = get_logger("py_kit.app")


class RequestIdMiddleware:
    """Give each request an id: the caller's ``X-Request-ID``, or a new one.

    It is on ``request.state`` (the error envelope, upstream calls), bound to
    every log line, and echoed on the response.

    PURE ASGI, and it has to stay so. ``BaseHTTPMiddleware`` (what
    ``@app.middleware("http")`` builds) puts its own ``receive`` in front of the
    app, behind which ``Request.is_disconnected()`` never turns true. The
    admission gate and the gateway's droppable calls both ask that, so with it
    every abandoned request still ran. ``test_disconnect.py`` holds this over a
    real socket; a test client has no connection to drop.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        request_id = request.headers.get(REQUEST_ID_HEADER) or uuid.uuid4().hex
        request.state.request_id = request_id
        clear_request_context()
        bind_request_context(request_id=request_id)

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        await self.app(scope, receive, send_with_id)


def create_app(
    settings: BaseServiceSettings,
    *,
    title: str,
    version: str,
    readiness_checks: Sequence[ReadinessCheck] = (),
    readiness_warnings: Sequence[ReadinessWarning] = (),
    lifespan: Lifespan[FastAPI] | None = None,
    body_limit: BodyLimitPolicy | None = None,
) -> FastAPI:
    """Build a service app with logging, probes, and the error envelope.

    ``lifespan`` is passed straight to FastAPI — services use it to own
    startup/shutdown resources (e.g. the gateway's upstream HTTP client).
    ``body_limit`` caps request bodies before routing (see
    :mod:`py_kit.body_limit`); the internet-facing gateway passes one, the
    internal services, which receive whole trees from it, do not.
    """
    configure_logging(settings)
    # docs_url/redoc_url OFF — AIRGAP-1, and this is the whole reason
    # scripts/check-air-gap.py exists. FastAPI's built-in explorer pages are
    # HTML that loads its JavaScript from the PUBLIC INTERNET: measured on
    # fastapi 0.139.0, `/docs` references cdn.jsdelivr.net (swagger-ui-bundle.js
    # + swagger-ui.css) and fastapi.tiangolo.com (favicon), and `/redoc` adds
    # fonts.googleapis.com. Every Loft service boots through this factory and
    # the gateway publishes :8000, so until now the ONE port a self-hoster
    # exposes served a page that is blank in an air-gapped shop — which
    # falsifies README.md's "the whole stack can run air-gapped" on the first
    # URL anyone tries. Nothing in the repo consumed these pages (measured: no
    # spec, script or doc references /docs or /redoc as a route).
    #
    # `/openapi.json` stays ON and is unaffected: it is generated in-process,
    # is the input to `packages/contracts` + the generated TS client, and is
    # what a self-hoster points their OWN local explorer at. Restoring an
    # interactive explorer means VENDORING the assets and passing
    # swagger_js_url/swagger_css_url at local paths — filed, not done here,
    # because a ~3 MB vendored bundle is not a one-line change.
    app = FastAPI(
        title=title,
        version=version,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
    )
    install_error_handlers(app)

    # The admission gate lives on app.state for every service, and costs two
    # integers in the services that never queue anything: only routes carrying
    # ``py_kit.admission.ADMISSION_CONTROL`` consult it (today, geometry's OCCT
    # surface — docs/PERF.md CONC-2). Installed here rather than per service so
    # the knobs, the metric names and the 503 envelope cannot drift apart.
    app.state.admission_gate = (
        AdmissionGate(
            concurrency=settings.admission_concurrency,
            queue_depth=settings.admission_queue_depth,
            max_wait_s=settings.admission_max_wait_s,
        )
        if settings.admission_enabled
        else None
    )

    # Response compression, wired ONCE for every service (DRY): the GLB mesh
    # route is the hottest binary path in the product and shipped raw until
    # PERF-4. Registered BEFORE the request-id middleware so it ends up
    # INNERMOST — Starlette applies user middleware outermost-last, and gzip
    # must sit closest to the routes so it sees a complete, buffered body and
    # can emit a correct ``Content-Length``, the length the browser uses for
    # download progress.
    #
    # WHEN THE FIRST STREAMING RESPONSE LANDS, READ THIS. Every response in the
    # product is buffered today, which is the only reason the placement above is
    # unambiguously right. A ``StreamingResponse`` or SSE endpoint inverts the
    # trade: gzip would buffer it to compress, destroying the incrementality that
    # was the point of streaming, and a long-lived SSE stream would simply never
    # flush. Starlette's gzip has no per-route opt-out, so the exemption has to be
    # explicit — send ``Content-Encoding: identity`` from that route, or move the
    # streaming endpoints onto a sub-application without this middleware. Do not
    # "fix" it by relaxing ``minimum_size``; the size is not the variable.
    app.add_middleware(
        GZipMiddleware,
        minimum_size=COMPRESSION_MINIMUM_SIZE,
        compresslevel=COMPRESSION_LEVEL,
    )

    # The body cap: OUTSIDE the router (so it runs before routing, auth and
    # any body read) and INSIDE the request-id middleware (so its 413 carries
    # the request's id like every other envelope).
    if body_limit is not None:
        app.add_middleware(BodyLimitMiddleware, policy=body_limit)

    app.add_middleware(RequestIdMiddleware)

    @app.get("/healthz", include_in_schema=False)
    async def healthz() -> dict[str, str]:
        """Liveness: 200 whenever the process is up."""
        return {"status": "ok"}

    @app.get("/readyz", include_in_schema=False)
    async def readyz() -> JSONResponse:
        """Readiness: run the provided checks; 503 with per-check detail."""
        checks: dict[str, str] = {}
        ready = True
        for check in readiness_checks:
            name = getattr(check, "__name__", type(check).__name__)
            try:
                status = await check()
            except Exception as exc:
                ready = False
                # Exception *type* only in the body — /readyz is unauthenticated
                # and str(exc) may embed secrets (e.g. a Postgres DSN). The full
                # message goes to the server-side log.
                checks[name] = f"error: {type(exc).__name__}"
                _logger.warning("readiness_check_failed", check=name, error=str(exc))
            else:
                checks[name] = status if status is not None else "ok"
        content: dict[str, object] = {
            "status": "ok" if ready else "unavailable",
            "checks": checks,
        }
        warnings = [text for warning in readiness_warnings if (text := warning())]
        if warnings:
            content["warnings"] = warnings
        return JSONResponse(status_code=200 if ready else 503, content=content)

    # Metrics LAST, so the middleware is OUTERMOST: what it times is what the
    # client waits for (compression, request-id binding, the error envelope and
    # the handler), not a handler-only slice that would flatter every number.
    # See :mod:`py_kit.metrics` for what is exported and the ``/metrics``
    # exposure posture — it is not public by default.
    install_metrics(app, settings)

    return app
