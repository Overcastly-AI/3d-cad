"""Loft shared service kit.

One source of truth for cross-service boilerplate (CLAUDE.md DRY rule):
env-driven config, structlog JSON logging, FastAPI app factory with
``/healthz`` + ``/readyz``, the standard error envelope, Prometheus ``/metrics``
(see ``docs/OBSERVABILITY.md``), and the arq queue client. Every Loft service
builds on this package.
"""

from py_kit.admission import AdmissionGate, AdmissionStats, JobKind
from py_kit.app import REQUEST_ID_HEADER, ReadinessCheck, create_app
from py_kit.body_limit import (
    REQUEST_TOO_LARGE_CODE,
    BodyLimitMiddleware,
    BodyLimitPolicy,
)
from py_kit.config import DEV_ENV, BaseServiceSettings, is_dev_env
from py_kit.errors import (
    ApiError,
    ClientGoneError,
    ConflictError,
    InternalError,
    NotFoundError,
    RateLimitExceededError,
    ServiceOverloadedError,
    UnauthorizedError,
    UpstreamTimeoutError,
    UpstreamUnavailableError,
    ValidationApiError,
    error_response,
    install_error_handlers,
)
from py_kit.logging import (
    bind_request_context,
    clear_request_context,
    configure_logging,
    get_logger,
)
from py_kit.metrics import METRICS_PATH, install_metrics
from py_kit.queue import QueueClient, QueueConfigurationError, redis_settings
from py_kit.ratelimit import RateLimiter
from py_kit.routes import (
    Operation,
    RouteSweep,
    documented_operations,
    iter_api_routes,
    route_dependencies,
    route_operations,
    sweep_routes,
)

__all__ = [
    "DEV_ENV",
    "METRICS_PATH",
    "REQUEST_ID_HEADER",
    "REQUEST_TOO_LARGE_CODE",
    "AdmissionGate",
    "AdmissionStats",
    "ApiError",
    "BaseServiceSettings",
    "BodyLimitMiddleware",
    "BodyLimitPolicy",
    "ClientGoneError",
    "ConflictError",
    "InternalError",
    "JobKind",
    "NotFoundError",
    "Operation",
    "QueueClient",
    "QueueConfigurationError",
    "RateLimitExceededError",
    "RateLimiter",
    "ReadinessCheck",
    "RouteSweep",
    "ServiceOverloadedError",
    "UnauthorizedError",
    "UpstreamTimeoutError",
    "UpstreamUnavailableError",
    "ValidationApiError",
    "bind_request_context",
    "clear_request_context",
    "configure_logging",
    "create_app",
    "documented_operations",
    "error_response",
    "get_logger",
    "install_error_handlers",
    "install_metrics",
    "is_dev_env",
    "iter_api_routes",
    "redis_settings",
    "route_dependencies",
    "route_operations",
    "sweep_routes",
]
