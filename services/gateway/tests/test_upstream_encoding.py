"""The gateway asks upstreams for ``identity`` (docs/PERF.md PERF-4).

py-kit gzips every service's responses, and httpx advertises ``gzip, deflate``
by default — so without this the gateway would make geometry compress a
1 MiB mesh, inflate it here, and re-compress it for the browser. Measured on
the PERF-4 N=200 tray: 20.6 ms to compress upstream plus 3.6 ms to inflate,
to save 2.6 ms of internal transfer; removing it cut the end-to-end gateway
mesh fetch from 57.8 ms to 31.4 ms. The browser still gets gzip — the
gateway's OWN response is compressed by py-kit's middleware.
"""

from __future__ import annotations

import asyncio
import socket

import httpx2 as httpx
from gateway.geometry import DEFAULT_GEOMETRY_TIMEOUT_S
from gateway.upstream import PEER_SILENT_MAX_S, create_upstream_client


def test_upstream_client_requests_identity() -> None:
    """The default header is set on the client, so every forward carries it."""
    client = create_upstream_client("http://geometry:8002", timeout_s=5.0)
    assert client.headers["accept-encoding"] == "identity"


def test_upstream_client_sends_identity_on_the_wire() -> None:
    """Behaviour, not configuration: what the upstream actually receives.

    ``forward`` builds its own per-request header dict (request id, principal,
    content-type); this pins that those do NOT displace the client default,
    which is the way this regresses.
    """
    seen: list[httpx.Headers] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers)
        return httpx.Response(200, content=b"ok")

    async def fetch() -> httpx.Response:
        client = create_upstream_client(
            "http://geometry:8002",
            timeout_s=5.0,
            transport=httpx.MockTransport(handler),
        )
        async with client:
            return await client.get(
                "/api/v1/meshes/sha256:abc", headers={"X-Request-ID": "r1"}
            )

    response = asyncio.run(fetch())

    assert response.status_code == 200
    assert seen[0]["accept-encoding"] == "identity"
    assert "gzip" not in seen[0]["accept-encoding"]
    assert seen[0]["x-request-id"] == "r1"


def test_upstream_sockets_notice_a_host_that_vanished() -> None:
    """It closes nothing, so only TCP keepalive ends a call that has no read
    limit, and it must do so before the 90 s the browser is kept waiting."""

    async def options() -> list[int]:
        async def answer(
            reader: asyncio.StreamReader, writer: asyncio.StreamWriter
        ) -> None:
            await reader.readuntil(b"\r\n\r\n")
            writer.write(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n")
            await reader.read()  # until the client has looked and left
            writer.close()

        server = await asyncio.start_server(answer, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        client = create_upstream_client(f"http://127.0.0.1:{port}", timeout_s=5.0)
        async with server, client, client.stream("GET", "/") as response:
            sock = response.extensions["network_stream"].get_extra_info("socket")
            tcp = socket.IPPROTO_TCP
            return [
                sock.getsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE),
                sock.getsockopt(tcp, socket.TCP_KEEPIDLE),
                sock.getsockopt(tcp, socket.TCP_KEEPINTVL),
                sock.getsockopt(tcp, socket.TCP_KEEPCNT),
                sock.getsockopt(tcp, socket.TCP_USER_TIMEOUT),
            ]

    on, idle, interval, count, unacknowledged_ms = asyncio.run(options())
    assert on
    assert idle + interval * count <= PEER_SILENT_MAX_S < DEFAULT_GEOMETRY_TIMEOUT_S
    # It would end a request that a busy worker has not read yet.
    assert unacknowledged_ms == 0
